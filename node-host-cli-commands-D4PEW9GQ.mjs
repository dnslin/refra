import { _ as validId } from "./node-native-process-C0gISC2z.mjs";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
// src/plugin/host-cli-commands.ts
var hostOperations = [
	"configuration",
	"receipt",
	"create",
	"status",
	"stop",
	"close",
	"history",
	"statements",
	"statement",
	"claim",
	"dispatch",
	"report",
	"open-discussion",
	"claim-followup",
	"recover-host",
	"artifact"
];
var usage = `Usage (the native client supplies the installed application context):
  refra --application configuration|status [--command-id ID]
  refra --application receipt --command-id ORIGINAL_ID
  refra --application create --revision N --request-id ID [--call-limit N --concurrency-limit N] [--allow-followups]
  refra --application claim --meeting-id ID --input-version N --seat-id ID --request-id ID
  refra --application claim-followup --meeting-id ID
  refra --application dispatch --meeting-id ID --input-version N --seat-id ID --attempt-id ID --exit-code CODE|unknown [--stdout FILE --stderr FILE]
  refra --application report --meeting-id ID --input-version N --seat-id ID --attempt-id ID --task-id ID --dispatch-id ID --message-id ID
  refra --application open-discussion --meeting-id ID --input-version N --authorization-id ID --allocate-call-limit N [--additional-call-limit N] --concurrency-limit N --confirm-scope TEXT --candidate FILE --sources ID,ID
  refra --application stop|close|history --meeting-id ID [close: --summary FILE; history: --round-id ID]
  refra --application statements --meeting-id ID [--after N]
  refra --application statement --meeting-id ID --statement-id ID [--offset N]
  refra --application recover-host --meeting-id ID --request-id ID --expected-owner ID --expected-run ID --confirm-recovery TEXT
  refra --application artifact --meeting-id ID --kind candidate|summary|stdout|stderr [--attempt-id ID] < STDIN
Discussion claim/dispatch/report: --round-id ID --candidate-id ID --candidate-revision N.
Followup dispatch/report: --followup-request-id ID --reference-statement-id ID; candidate flags reference context, not votes.
All actions accept --command-id ID. Only a direct successful claim may authorize one external Orca dispatch.
No sender/project/profile overrides, manual bind or automatic member launch. Unknown: retain commandId and read receipt.`;
async function parseHostArguments(operation, args) {
	const refs = [
		"round-id",
		"candidate-id",
		"candidate-revision"
	];
	const scope = [
		"meeting-id",
		"input-version",
		"seat-id"
	];
	const attempt = [
		...scope,
		"attempt-id",
		...refs,
		"followup-request-id",
		"reference-statement-id"
	];
	const options = {
		configuration: [],
		status: [],
		receipt: [],
		create: [
			"revision",
			"request-id",
			"call-limit",
			"concurrency-limit",
			"allow-followups"
		],
		claim: [
			...scope,
			"request-id",
			...refs
		],
		"claim-followup": ["meeting-id"],
		dispatch: [
			...attempt,
			"exit-code",
			"stdout",
			"stderr"
		],
		report: [
			...attempt,
			"task-id",
			"dispatch-id",
			"message-id"
		],
		"open-discussion": [
			"meeting-id",
			"input-version",
			"authorization-id",
			"allocate-call-limit",
			"additional-call-limit",
			"concurrency-limit",
			"confirm-scope",
			"candidate",
			"sources"
		],
		history: ["meeting-id", "round-id"],
		statements: ["meeting-id", "after"],
		statement: [
			"meeting-id",
			"statement-id",
			"offset"
		],
		stop: ["meeting-id"],
		close: ["meeting-id", "summary"],
		"recover-host": [
			"meeting-id",
			"request-id",
			"expected-owner",
			"expected-run",
			"confirm-recovery"
		],
		artifact: [
			"meeting-id",
			"attempt-id",
			"kind"
		]
	};
	if (!operation || !Object.hasOwn(options, operation)) throw new Error("不支持的主持命令；prepare-create/prepare-recover 仅为内部一次性引导，不开放 bind 或身份覆盖。");
	const { values } = parseArgs({
		args,
		options: Object.fromEntries(["command-id", ...options[operation]].map((name) => [name, { type: name === "allow-followups" ? "boolean" : "string" }]))
	});
	const text = (name) => {
		const value = values[name];
		if (typeof value !== "string" || !value.length) throw new Error(`缺少 --${name}。`);
		return value;
	};
	const integer = (name) => {
		const value = text(name);
		if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`--${name} 需要非负安全整数。`);
		return Number(value);
	};
	const file = (name) => readFile(text(name), "utf8");
	const commandId = typeof values["command-id"] === "string" ? values["command-id"] : operation === "receipt" ? text("command-id") : typeof values["request-id"] === "string" ? values["request-id"] : randomUUID();
	if (!validId(commandId)) throw new Error("commandId 格式无效。");
	if (operation === "receipt") return {
		commandId,
		action: "receipt"
	};
	if (operation === "artifact") {
		const meetingId = text("meeting-id"), kind = text("kind"), attemptId = values["attempt-id"] === void 0 ? void 0 : text("attempt-id");
		if (!validId(meetingId) || attemptId !== void 0 && !validId(attemptId) || ![
			"candidate",
			"summary",
			"stdout",
			"stderr"
		].includes(kind) || ["stdout", "stderr"].includes(kind) && attemptId === void 0) throw new Error("材料参数无效；stdout/stderr 需要原 attempt-id，不接受输出路径。");
		return {
			commandId,
			action: {
				operation,
				meetingId,
				...attemptId ? { attemptId } : {},
				kind
			}
		};
	}
	let discussion;
	if (refs.some((name) => values[name] !== void 0) && [
		"claim",
		"dispatch",
		"report"
	].includes(operation)) discussion = {
		roundId: text("round-id"),
		candidateId: text("candidate-id"),
		candidateRevision: integer("candidate-revision")
	};
	let action;
	switch (operation) {
		case "configuration":
		case "status":
			action = { operation };
			break;
		case "create":
			action = {
				operation,
				configurationRevision: integer("revision"),
				requestId: text("request-id"),
				...values["call-limit"] !== void 0 || values["concurrency-limit"] !== void 0 ? { limits: {
					callLimit: integer("call-limit"),
					concurrencyLimit: integer("concurrency-limit")
				} } : {},
				...values["allow-followups"] ? { allowFollowups: true } : {}
			};
			break;
		case "recover-host":
			action = {
				operation,
				meetingId: text("meeting-id"),
				requestId: text("request-id"),
				expectedOwner: text("expected-owner"),
				expectedRun: text("expected-run"),
				confirmation: text("confirm-recovery")
			};
			break;
		case "claim":
			action = {
				operation,
				meetingId: text("meeting-id"),
				inputVersion: integer("input-version"),
				seatId: text("seat-id"),
				requestId: text("request-id"),
				...discussion ? { discussion } : {}
			};
			break;
		case "claim-followup":
		case "stop":
			action = {
				operation,
				meetingId: text("meeting-id")
			};
			break;
		case "close":
			action = {
				operation,
				meetingId: text("meeting-id"),
				...values.summary !== void 0 ? { hostSummary: await file("summary") } : {}
			};
			break;
		case "history":
			action = {
				operation,
				meetingId: text("meeting-id"),
				...values["round-id"] !== void 0 ? { roundId: text("round-id") } : {}
			};
			break;
		case "statements":
			action = {
				operation,
				meetingId: text("meeting-id"),
				...values.after !== void 0 ? { after: integer("after") } : {}
			};
			break;
		case "statement":
			action = {
				operation,
				meetingId: text("meeting-id"),
				statementId: text("statement-id"),
				...values.offset !== void 0 ? { offset: integer("offset") } : {}
			};
			break;
		case "open-discussion":
			action = {
				operation,
				meetingId: text("meeting-id"),
				inputVersion: integer("input-version"),
				authorizationId: text("authorization-id"),
				additionalCallLimit: values["additional-call-limit"] === void 0 ? 0 : integer("additional-call-limit"),
				...values["allocate-call-limit"] !== void 0 ? { allocatedCallLimit: integer("allocate-call-limit") } : {},
				concurrencyLimit: integer("concurrency-limit"),
				scopeConfirmation: text("confirm-scope"),
				candidateText: await file("candidate"),
				sourceStatementIds: text("sources").split(",")
			};
			break;
		case "dispatch":
		case "report": {
			const followup = values["followup-request-id"] !== void 0 || values["reference-statement-id"] !== void 0 ? {
				requestId: text("followup-request-id"),
				referenceStatementId: text("reference-statement-id"),
				...discussion ? { candidate: discussion } : {}
			} : void 0;
			const scope = {
				meetingId: text("meeting-id"),
				inputVersion: integer("input-version"),
				seatId: text("seat-id"),
				attemptId: text("attempt-id"),
				...followup ? { followup } : discussion ? { discussion } : {}
			};
			action = operation === "dispatch" ? {
				operation,
				...scope,
				exitCode: text("exit-code") === "unknown" ? null : integer("exit-code"),
				stdout: values.stdout === void 0 ? "" : await file("stdout"),
				stderr: values.stderr === void 0 ? "" : await file("stderr")
			} : {
				operation,
				...scope,
				taskId: text("task-id"),
				dispatchId: text("dispatch-id"),
				messageId: text("message-id")
			};
			break;
		}
		default: throw new Error("不支持的主持命令。");
	}
	return {
		commandId,
		action
	};
}
export { parseHostArguments as n, usage as r, hostOperations as t };
