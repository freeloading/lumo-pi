import { stream as openAIStream } from "@earendil-works/pi-ai/api/openai-completions";
import type {
	Api,
	AssistantMessageEventStream,
	Model,
	SimpleStreamOptions,
	TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const API_BASE_URL = "https://lumo.proton.me/api/ai/v1";
const APP_VERSION = "web-lumo@2.1.1.9";
const ACCEPT = "application/vnd.protonmail.v1+json";
const MAX_OUTPUT_TOKENS = 8192;
const CONTEXT_WINDOW = 131072;
const MODEL_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const MODELS = [
	{
		type: "chat" as const,
		id: "lumo-lite",
		name: "Lumo Lite",
		reasoning: false,
		input: ["text", "image"] as ("text" | "image")[],
		cost: MODEL_COST,
		contextWindow: CONTEXT_WINDOW,
		maxTokens: MAX_OUTPUT_TOKENS,
	},
	{
		type: "chat" as const,
		id: "lumo-max",
		name: "Lumo Max",
		reasoning: true,
		input: ["text", "image"] as ("text" | "image")[],
		cost: MODEL_COST,
		contextWindow: CONTEXT_WINDOW,
		maxTokens: MAX_OUTPUT_TOKENS,
	},
	{
		type: "chat" as const,
		id: "apertus-15",
		name: "Apertus 1.5",
		reasoning: false,
		input: ["text", "image"] as ("text" | "image")[],
		cost: MODEL_COST,
		contextWindow: CONTEXT_WINDOW,
		maxTokens: MAX_OUTPUT_TOKENS,
	},
];

function guestReferrer(): string {
	return `https://lumo.proton.me/guest/c/${crypto.randomUUID()}`;
}

function requestHeaders(): Record<string, string> {
	return {
		accept: ACCEPT,
		"accept-language": "en-US,en;q=0.9",
		"content-type": "application/json",
		priority: "u=1, i",
		"x-pm-appversion": APP_VERSION,
		"x-pm-locale": "en_US",
	};
}

function generateResumeToken(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function streamLumo(
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
): AssistantMessageEventStream {
	if (model.api !== "openai-completions") {
		throw new Error(`Unsupported Lumo API: ${model.api}`);
	}
	const openAIModel = model as Model<"openai-completions">;
	const fetchImpl = options?.fetch ?? fetch;
	const lumoFetch = Object.assign(
		async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
			const headers = new Headers(input instanceof Request ? input.headers : undefined);
			new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
			headers.delete("authorization");
			return fetchImpl(input, {
				...init,
				headers,
				referrer: guestReferrer(),
			});
		},
		{
			preconnect: (...args: Parameters<typeof fetch.preconnect>) =>
				fetchImpl.preconnect(...args),
		},
	);

	return openAIStream(openAIModel, context, {
		...options,
		apiKey: options?.apiKey ?? "lumo-guest",
		headers: {
			...options?.headers,
			...requestHeaders(),
			"x-lumo-resume-token": generateResumeToken(),
		},
		fetch: lumoFetch,
		onPayload: async (payload, requestModel) => {
			const callerPayload = await options?.onPayload?.(payload, requestModel);
			const basePayload = callerPayload === undefined ? payload : callerPayload;
			if (!isRecord(basePayload)) {
				throw new Error("Lumo request payload must be a JSON object");
			}

			const existingLumo = isRecord(basePayload.lumo) ? basePayload.lumo : {};
			return {
				...basePayload,
				stream: true,
				stream_options: {
					...(isRecord(basePayload.stream_options) ? basePayload.stream_options : {}),
					include_usage: true,
				},
				...(openAIModel.reasoning
					? { reasoning_effort: options?.reasoning ? "high" : "none" }
					: {}),
				lumo: {
					...existingLumo,
					client_type: "frontend",
					target: "message",
					job_id: crypto.randomUUID(),
					request_id: crypto.randomUUID(),
					resumable: true,
				},
			};
		},
	});
}

export default function (pi: ExtensionAPI): void {
	pi.registerProvider("proton-lumo", {
		name: "Proton Lumo",
		api: "openai-completions",
		baseUrl: API_BASE_URL,
		apiKey: "lumo-guest",
		models: MODELS,
		streamSimple: (model, context, options) => {
			if (model.api !== "openai-completions") {
				throw new Error(`Unsupported Lumo API: ${model.api}`);
			}
			return streamLumo(model, context, options);
		},
	});
}
