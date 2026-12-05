import { C as record, _ as validId, s as isMissing, v as samePath } from "./node-native-process-C0gISC2z.mjs";
import { a as verifyHost, r as identifyLocalHost } from "./node-host-identity-D2klHfuZ.mjs";
import { lstat, mkdir, open, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { constants } from "node:fs";
import { setTimeout } from "node:timers/promises";
// src/plugin/reminder-bridge.ts
var maxBytes = 65536;
var reminderReceiptTimeout = 6e4;
function reminderDirectory(state, attemptId) {
	if (!validId(attemptId)) throw new Error("提醒尝试标识无效。");
	return join(state, `reminder-${attemptId}`);
}
async function assertDirectory(path) {
	if (!(await lstat(path)).isDirectory() || !samePath(await realpath(path), path)) throw new Error("提醒目录不属于已核验的会议库。");
}
async function reminderJSON(path) {
	await assertDirectory(dirname(path));
	const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const info = await fd.stat();
		if (!info.isFile() || info.size > maxBytes) throw new Error("提醒回执不是有界普通文件。");
		return JSON.parse(await fd.readFile("utf8"));
	} finally {
		await fd.close();
	}
}
async function readReminderReceipt(state, attemptId) {
	try {
		const value = record(await reminderJSON(join(reminderDirectory(state, attemptId), "receipt.json")));
		if (value?.attemptId !== attemptId || value.state !== "sent" && value.state !== "failed" && value.state !== "unknown") throw new Error("提醒回执的尝试标识或状态不匹配。");
		return value;
	} catch (error) {
		if (!isMissing(error)) throw error;
	}
}
async function atomicJSON(path, value) {
	const temporary = `${path}.tmp`;
	await writeFile(temporary, JSON.stringify(value), {
		flag: "wx",
		mode: 384
	});
	await rename(temporary, path);
}
var quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
async function beginReminder(state, job, runtime, bridge, recordCreation) {
	const directory = reminderDirectory(state, job.attemptId);
	await mkdir(directory, { mode: 448 });
	const filename = join(directory, "job.json");
	await atomicJSON(filename, job);
	const timeout = new AbortController();
	try {
		const created = await Promise.race([bridge.create({
			workspaceId: job.owner.workspaceId,
			title: "Refra提醒",
			command: `exec ${[
				runtime.node,
				runtime.runner,
				filename
			].map(quote).join(" ")}`
		}), setTimeout(1e4, void 0, { signal: timeout.signal }).then(() => {
			throw new Error("terminal.create 结果未确认");
		})]);
		recordCreation({ created });
		if (!/^term_[\w-]+$/.test(created.terminalId) || [job.owner.handle, ...job.memberHandles].includes(created.terminalId)) throw new Error("terminal.create 未返回独立提醒终端身份。");
		await atomicJSON(join(directory, "created.json"), created);
	} finally {
		timeout.abort();
	}
}
async function sendReminder(job, terminalId, self, query, once, send, bodyPath) {
	const base = { attemptId: job.attemptId };
	if (!self || self !== terminalId || [job.owner.handle, ...job.memberHandles].includes(self)) return {
		...base,
		state: "failed",
		reason: "bridge_identity"
	};
	try {
		const shell = await identifyLocalHost(self, query);
		if (shell.handle !== terminalId || shell.root !== job.owner.root || shell.workspaceId !== job.owner.workspaceId || shell.projectId !== job.owner.projectId || await verifyHost(job.owner, query) !== "bound") return {
			...base,
			state: "failed",
			reason: "workspace_or_owner"
		};
	} catch {
		return {
			...base,
			state: "failed",
			reason: "identity_lookup"
		};
	}
	if (!await once()) return {
		...base,
		state: "unknown",
		reason: "send_already_attempted"
	};
	const to = `run:${job.owner.runId}`;
	const receipt = await send([
		"orchestration",
		"send",
		"--from",
		self,
		"--to",
		to,
		"--type",
		"status",
		"--subject",
		"Refra：有待答追问",
		"--body-file",
		bodyPath,
		"--environment",
		"local",
		"--json",
		"--full"
	]);
	let committed = false;
	try {
		const envelope = record(JSON.parse(receipt.stdout));
		const message = record(record(envelope?.result)?.message);
		committed = receipt.exitCode === 0 && envelope?.ok === true && typeof message?.id === "string" && /^msg_[\w-]+$/.test(message.id) && message.to_handle === to && message.run_id === job.owner.runId && message.from_handle === self;
	} catch {}
	return {
		...base,
		state: committed ? "sent" : "unknown",
		send: receipt
	};
}
export { reminderReceiptTimeout as a, reminderJSON as i, readReminderReceipt as n, sendReminder as o, reminderDirectory as r, beginReminder as t };
