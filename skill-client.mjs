import { c as resolveSkillEntry } from "./node-skill-entry-BUETT8qY.mjs";
import { t as hostOperations } from "./node-host-cli-commands-4n4pmU7s.mjs";
import { a as maximumDeliveryBytes } from "./node-host-protocol-B60kM4TM.mjs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { parseArgs, promisify } from "node:util";
// src/plugin/skill-client.ts
var commandId;
async function main(args) {
	const [path, operation, ...extra] = args;
	if (!path || ![
		"--help",
		"help",
		...hostOperations
	].includes(operation ?? "")) throw new Error("Usage: skill-client <installed entry.json> <host operation> [arguments]；通过 --help 读取完整命令。");
	const ids = parseArgs({
		args: extra,
		strict: false,
		allowPositionals: true,
		options: {
			"command-id": { type: "string" },
			"request-id": { type: "string" }
		}
	}).values;
	commandId = typeof ids["command-id"] === "string" ? ids["command-id"] : ![
		"--help",
		"help",
		"receipt"
	].includes(operation) ? typeof ids["request-id"] === "string" ? ids["request-id"] : randomUUID() : void 0;
	if (commandId && ids["command-id"] === void 0) extra.push("--command-id", commandId);
	const exec = promisify(execFile);
	const cli = process.env.ORCA_CLI_COMMAND ?? (process.env.ORCA_DEV_REPO_ROOT ? "orca-dev" : process.platform === "linux" ? "orca-ide" : "orca");
	const route = await resolveSkillEntry(path, async () => {
		const { stdout } = await exec(cli, [
			"status",
			"--environment",
			"local",
			"--json"
		], {
			env: process.env,
			shell: false,
			timeout: 2e3,
			killSignal: "SIGKILL",
			maxBuffer: maximumDeliveryBytes + 1
		});
		return JSON.parse(stdout);
	});
	const [command, ...prefix] = route.clientArgv;
	const execution = exec(command, [
		...prefix,
		operation,
		...extra
	], {
		env: {
			...process.env,
			ORCA_REFRA_CONTEXT: route.contextPath
		},
		shell: false,
		encoding: "utf8",
		timeout: 3e4,
		killSignal: "SIGKILL",
		maxBuffer: maximumDeliveryBytes + 1
	});
	if (operation === "artifact" && execution.child.stdin) {
		const input = execution.child.stdin;
		input.on("error", () => process.stdin.unpipe(input));
		process.stdin.pipe(input);
	}
	const result = await execution.catch((error) => {
		if (error instanceof Error && "code" in error && typeof error.code === "number" && !("signal" in error && error.signal) && !("killed" in error && error.killed === true) && "stdout" in error && typeof error.stdout === "string" && "stderr" in error && typeof error.stderr === "string") {
			process.exitCode = error.code;
			return {
				stdout: error.stdout,
				stderr: error.stderr
			};
		}
		throw error;
	});
	process.stdout.write(result.stdout);
	process.stderr.write(result.stderr);
}
try {
	await main(process.argv.slice(2));
} catch (error) {
	if (error instanceof Error) {
		const code = "code" in error ? error.code : void 0;
		const signal = "signal" in error ? error.signal : void 0;
		const reason = code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "output_limit" : "killed" in error && error.killed === true ? "timeout" : typeof signal === "string" ? "signal" : void 0;
		if (reason) console.error(JSON.stringify({
			ok: false,
			...commandId ? { commandId } : {},
			error: {
				code: "execution_unknown",
				reason,
				message: "子进程未正常完成，输出可能不完整；若已有 commandId，请按原 ID 核对，不要盲目重发。"
			},
			partialStdout: "stdout" in error && typeof error.stdout === "string" ? error.stdout : "",
			partialStderr: "stderr" in error && typeof error.stderr === "string" ? error.stderr : "",
			...typeof signal === "string" ? { signal } : {}
		}));
		else console.error(error.message);
	} else console.error(String(error));
	process.exitCode = 1;
}
export {};
