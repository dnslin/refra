import { C as record, _ as validId, i as processEnvironment, n as executeNative, s as isMissing, v as samePath } from "./node-native-process-C0gISC2z.mjs";
import { i as reminderJSON, n as readReminderReceipt, o as sendReminder, r as reminderDirectory } from "./node-reminder-bridge-BkbEH6yE.mjs";
import { rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
// src/plugin/reminder-runner.ts
async function runReminder(filename, env = process.env) {
	env = processEnvironment(env);
	if (!isAbsolute(filename) || !samePath(resolve(filename), filename) || basename(filename) !== "job.json") throw new Error("提醒任务需要应用目录中的 job.json 绝对路径。");
	const directory = dirname(filename), state = dirname(directory);
	const value = record(await reminderJSON(filename));
	if (!validId(value?.attemptId) || !validId(value.meetingId) || !validId(value.requestId) || reminderDirectory(state, value.attemptId) !== directory || typeof value.cli !== "string" || !isAbsolute(value.cli) || !record(value.owner) || !Array.isArray(value.memberHandles)) throw new Error("提醒任务格式无效。");
	const job = value;
	const previous = await readReminderReceipt(state, job.attemptId);
	if (previous) return previous;
	const bodyPath = join(directory, "body.txt");
	await writeFile(bodyPath, `Refra会议 ${job.meetingId} 有待答追问。请在原主持终端使用已安装的 refra 技能，核对原 requestId=${job.requestId} 后领取并回答。此提醒不是执行授权，不增加模型调用预算；不要新建请求或盲目重发。\n`, { mode: 384 });
	let receipt;
	try {
		const deadline = Date.now() + 1e4;
		let created;
		while (!created) {
			try {
				created = record(await reminderJSON(join(directory, "created.json")));
			} catch (error) {
				if (!isMissing(error)) throw error;
			}
			if (created) break;
			if (Date.now() >= deadline) throw new Error("terminal.create 回执未确认");
			await setTimeout(25);
		}
		if (typeof created.terminalId !== "string") throw new Error("terminal.create 缺少终端身份");
		const queryEnv = { ...env };
		for (const key of Object.keys(queryEnv)) if (key.startsWith("ORCA_")) delete queryEnv[key];
		const command = async (args) => {
			try {
				const { stdout, stderr } = await executeNative(job.cli, args, {
					env: queryEnv,
					timeout: 4e3,
					killSignal: "SIGKILL",
					maxBuffer: 1048576
				});
				return {
					exitCode: 0,
					stdout,
					stderr
				};
			} catch (error) {
				const cause = error;
				return {
					exitCode: typeof cause.code === "number" ? cause.code : null,
					stdout: cause.stdout ?? "",
					stderr: cause.stderr || cause.message
				};
			}
		};
		receipt = await sendReminder(job, created.terminalId, env.ORCA_TERMINAL_HANDLE, async (args) => {
			const result = await command([
				...args,
				"--environment",
				"local",
				"--json"
			]);
			const envelope = record(JSON.parse(result.stdout));
			if (result.exitCode !== 0 || envelope?.ok !== true) throw new Error("提醒身份查询未返回成功信封。");
			return envelope.result;
		}, async () => {
			try {
				await writeFile(join(directory, "send.once"), "", {
					flag: "wx",
					mode: 384
				});
				return true;
			} catch (error) {
				if (error.code === "EEXIST") return false;
				throw error;
			}
		}, command, bodyPath);
	} catch (error) {
		receipt = {
			attemptId: job.attemptId,
			state: "unknown",
			reason: error instanceof Error ? error.message : String(error)
		};
	}
	if (receipt.reason === "send_already_attempted") return receipt;
	const temporary = join(directory, `receipt-${process.pid}.tmp`);
	await writeFile(temporary, JSON.stringify(receipt), {
		flag: "wx",
		mode: 384
	});
	await rename(temporary, join(directory, "receipt.json"));
	return receipt;
}
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) try {
	if (process.argv.length !== 3) throw new Error("Usage: reminder-runner <application job.json>");
	await runReminder(process.argv[2]);
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
export { runReminder };
