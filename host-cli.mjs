import { C as record, _ as validId, c as listDeliveries, d as plainDirectory, f as publishDelivery, g as takeGrant, o as deliveryName, p as readDelivery, s as isMissing, u as parseCommand } from "./node-native-process-C0gISC2z.mjs";
import { r as identifyLocalHost, t as currentCoordinatorRun } from "./node-host-identity-D2klHfuZ.mjs";
import { a as failure, c as recoveryObjective, n as readApplicationRuntime, t as applicationDirectories } from "./node-application-runtime-Ci57c9mi.mjs";
import { n as parseHostArguments, r as usage } from "./node-host-cli-commands-D4PEW9GQ.mjs";
import { r as queryIntegrationResult } from "./node-integration-resources-CZV3-q48.mjs";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
// src/plugin/host-bootstrap.ts
function resolveCreateHost(actor, requestId, query, reserve) {
	return resolveHostRun(actor, `Refra ${requestId}`, query, reserve);
}
function resolveRecoveryHost(actor, action, query, reserve) {
	return resolveHostRun(actor, recoveryObjective(action), query, reserve, true);
}
async function resolveHostRun(actor, objective, query, reserve, matchAppeared = false) {
	const current = () => currentCoordinatorRun(actor.handle, query);
	const run = await current();
	if (run) return {
		...actor,
		runId: run.id
	};
	await reserve();
	const appeared = await current();
	if (appeared) {
		if (matchAppeared && appeared.objective !== objective) throw new Error("当前 Run 不是原恢复引导；请核对原 run-current，不重新创建。");
		return {
			...actor,
			runId: appeared.id
		};
	}
	let reply;
	let request;
	try {
		reply = record(record(await query([
			"orchestration",
			"run-create",
			"--from",
			actor.handle,
			"--objective",
			objective,
			"--full"
		]))?.run);
	} catch (error) {
		const id = record(error)?.requestId;
		if (typeof id === "string") request = id;
	}
	const confirmed = await current().catch(() => null);
	if (confirmed?.objective === objective && (!reply || reply.id === confirmed.id)) return {
		...actor,
		runId: confirmed.id
	};
	throw new Error(`Run 创建结果未确认；不重新创建。先在原终端核对 run-current${request ? ` 或 request-show --request ${request}` : ""}。`);
}
// src/plugin/host-cli-artifacts.ts
async function materialDirectory(dirs, meetingId, attemptId) {
	if (!validId(meetingId) || attemptId !== void 0 && !validId(attemptId)) throw new Error("材料需要合法的会议与尝试标识。");
	const artifacts = await plainDirectory(join(dirs.state, "artifacts"), true);
	const meeting = await plainDirectory(join(artifacts, meetingId), true);
	const group = await plainDirectory(join(meeting, attemptId === void 0 ? "materials" : "attempts"), true);
	return plainDirectory(join(group, attemptId ?? randomUUID()), true);
}
async function writeClaimArtifacts(dirs, work) {
	const directory = await materialDirectory(dirs, work.meetingId, work.attemptId);
	const artifacts = {
		specPath: join(directory, "spec.txt"),
		stdoutPath: join(directory, "stdout.txt"),
		stderrPath: join(directory, "stderr.txt"),
		summaryPath: join(directory, "summary.txt")
	};
	await writeFile(artifacts.specPath, work.spec, {
		flag: "wx",
		mode: 384
	});
	return {
		...work,
		artifacts
	};
}
async function writeHostArtifact(dirs, request) {
	const chunks = [];
	let size = 0;
	for await (const value of process.stdin) {
		const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
		size += chunk.length;
		if (size > 65536) throw new Error("材料超过 64 KiB；未写入，不截断。");
		chunks.push(chunk);
	}
	const content = Buffer.concat(chunks, size);
	if (request.kind === "candidate" || request.kind === "summary") {
		const text = content.toString("utf8");
		if (!text.trim() || text.length > 4e3) throw new Error("候选与总结需要 1–4000 字符；未写入，不截断。");
	}
	const directory = await materialDirectory(dirs, request.meetingId, request.attemptId);
	const path = join(directory, `${request.kind}.txt`);
	await writeFile(path, content, {
		flag: "wx",
		mode: 384
	});
	return path;
}
// src/plugin/host-cli.ts
async function readReceipt(directory, filename, commandId) {
	try {
		const value = record(await readDelivery(directory, filename)), result = record(value?.result);
		if (value?.commandId !== commandId || result?.contractVersion !== 1 || typeof result.ok !== "boolean") throw new Error("回执标识或协议版本无效。");
		return value;
	} catch (error) {
		if (!isMissing(error)) throw error;
		return null;
	}
}
function print(receipt, work) {
	const result = receipt.result.ok && receipt.result.value.state === "claimed" ? {
		...receipt.result,
		value: {
			state: "claimed",
			attemptId: receipt.result.value.attemptId,
			executionGranted: !!work,
			...work ? { work } : {}
		}
	} : receipt.result;
	console.log(JSON.stringify({
		commandId: receipt.commandId,
		result
	}));
	if (!receipt.result.ok) process.exitCode = receipt.result.error.code === "receipt_pending" ? 2 : 1;
}
var pending = (commandId, detail = "") => ({
	commandId,
	result: failure("receipt_pending", `尚未确认原回执；请保留 commandId 核对，不要盲重发。${detail}`)
});
var preparationId = (commandId) => `prepare-${createHash("sha256").update(commandId).digest("hex").slice(0, 56)}`;
async function exchange(dirs, delivery) {
	const filename = deliveryName(delivery), previous = await readReceipt(dirs.receipts, filename, delivery.commandId);
	if (previous) return {
		receipt: previous,
		fresh: false
	};
	await publishDelivery(dirs.inbox, filename, delivery);
	const deadline = Date.now() + 12e3;
	while (Date.now() < deadline) {
		const response = await readReceipt(dirs.receipts, filename, delivery.commandId);
		if (response) return {
			receipt: response,
			fresh: true
		};
		await setTimeout(50);
	}
	return {
		receipt: pending(delivery.commandId),
		fresh: false
	};
}
async function main(argv) {
	if (!argv.length || argv[0] === "--help" || argv[0] === "help") {
		console.log(usage);
		return;
	}
	if (argv[0] !== "--application") throw new Error("唯一入口需要 --application 和安装上下文；不会降级项目协议。");
	const [operation, ...args] = argv.slice(1);
	if (operation === "--help" || operation === "help") {
		console.log(usage);
		return;
	}
	const { commandId, action } = await parseHostArguments(operation, args);
	const runtime = await readApplicationRuntime(process.env.ORCA_REFRA_CONTEXT);
	const query = async (args) => {
		try {
			return await queryIntegrationResult(process.env, args);
		} catch (error) {
			const cause = record(error);
			if (typeof cause?.stdout === "string") try {
				const id = record(record(record(JSON.parse(cause.stdout))?.error)?.data)?.orchestrationRequestId;
				if (typeof id === "string") Object.assign(error, { requestId: id });
			} catch {}
			throw error;
		}
	};
	const origin = await identifyLocalHost(process.env.ORCA_TERMINAL_HANDLE, query);
	const dirs = await applicationDirectories(runtime, origin, action !== "receipt");
	if (!dirs) {
		print(pending(commandId));
		return;
	}
	if (action === "receipt") {
		const all = await listDeliveries(dirs.receipts);
		const originals = all.filter((name) => name.startsWith(`${commandId}.`));
		const names = originals.length ? originals : all.filter((name) => name.startsWith(`${preparationId(commandId)}.`));
		if (names.length > 1) {
			print({
				commandId,
				result: failure("command_id_conflict", "同一 commandId 有多个回执。")
			});
			return;
		}
		const receipt = names.length ? await readReceipt(dirs.receipts, names[0], originals.length ? commandId : preparationId(commandId)) : null;
		print(receipt ? {
			...receipt,
			commandId
		} : pending(commandId));
		return;
	}
	if (action.operation === "artifact") {
		const path = await writeHostArtifact(dirs, action);
		console.log(JSON.stringify({
			commandId,
			path
		}));
		return;
	}
	const command = (actor, action, id = commandId) => {
		const parsed = parseCommand({
			protocolVersion: 1,
			commandId: id,
			issuedAt: Date.now(),
			actor,
			action,
			runtime: {
				installationId: runtime.installationId,
				profileId: runtime.profileId
			}
		});
		if (!parsed) throw new Error("命令字段不符合主持协议；未提交。");
		return parsed;
	};
	let bootstrapFailure;
	try {
		const reserve = async (prepare) => {
			const { receipt } = await exchange(dirs, command(origin, prepare, preparationId(commandId)));
			if (!receipt.result.ok || receipt.result.value.state !== "bootstrap_granted") {
				bootstrapFailure = {
					...receipt,
					commandId
				};
				throw new Error("Run 引导未获授权。");
			}
			if (!await takeGrant(dirs.receipts, receipt.result.value.grantId)) throw new Error("Run 引导已使用，结果尚未确认；请核对原 run-current，不重新创建。");
		};
		const delivery = command(action.operation === "create" ? await resolveCreateHost(origin, action.requestId, query, () => reserve({
			...action,
			operation: "prepare-create"
		})) : action.operation === "recover-host" ? await resolveRecoveryHost(origin, action, query, () => reserve({
			...action,
			operation: "prepare-recover"
		})) : action.operation === "configuration" ? origin : {
			...origin,
			runId: (await currentCoordinatorRun(origin.handle, query))?.id
		}, action);
		const claim = action.operation === "claim" || action.operation === "claim-followup";
		const direct = !claim || await takeGrant(dirs.receipts, `claim-${createHash("sha256").update(commandId).digest("hex").slice(0, 58)}`);
		const { receipt, fresh } = await exchange(dirs, delivery);
		print(receipt, direct && fresh && claim && receipt.result.ok && receipt.result.value.state === "claimed" && receipt.grant && await takeGrant(dirs.receipts, receipt.grant.attemptId) ? await writeClaimArtifacts(dirs, receipt.grant) : void 0);
	} catch (error) {
		print(bootstrapFailure ?? pending(commandId, error instanceof Error ? error.message : String(error)));
	}
}
try {
	await main(process.argv.slice(2));
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
export {};
