import { stream as openAIStream } from "@earendil-works/pi-ai/api/openai-completions";
import type {
	Api,
	AssistantMessageEventStream,
	Model,
	SimpleStreamOptions,
	TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const API_BASE_URL = "https://lumo.proton.me/api/ai/v1";
const APP_VERSION = "web-lumo@2.1.1.9";
const ACCEPT = "application/vnd.protonmail.v1+json";
const MAX_OUTPUT_TOKENS = 819200;
const CONTEXT_WINDOW = 131072;
const MODEL_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const TEXT_IMAGE = ["text", "image"] as ("text" | "image")[];
export interface LumoApiModel {
	object: "model";
	id: string;
	created: number;
	owned_by: string;
	capabilities?: Record<string, boolean>;
	name?: string;
	description?: string;
	max_context_length: number;
	aliases?: string[];
	deprecation?: string | null;
	deprecation_replacement_model?: string | null;
	default_model_temperature?: number;
	archived?: boolean;
}

export type LumoModelsListResponse = {
	object: "list";
	data: LumoApiModel[];
};

const MODELS = [
	{
		type: "chat",
		id: "lumo-lite",
		name: "Lumo Lite",
		cost: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
		},
		contextWindow: 131072,
		maxTokens: 819200,
		input: ["text", "image"],
		reasoning: true,
		label: "Fast, efficient model for everyday tasks.",
		samplingParams: {
			temperature: 1,
		},
	},
	{
		type: "chat",
		id: "lumo-max",
		name: "Lumo Max",
		cost: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
		},
		contextWindow: 131072,
		maxTokens: 819200,
		input: ["text", "image"],
		reasoning: true,
		label: "More capable model for complex reasoning and longer context.",
		samplingParams: {
			temperature: 1,
		},
	},
	{
		type: "chat",
		id: "apertus-15",
		name: "Apertus 1.5",
		cost: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
		},
		contextWindow: 131072,
		maxTokens: 819200,
		input: ["text", "image"],
		reasoning: true,
		label: "Fully open, Swiss-made model for lighter tasks",
		samplingParams: {
			temperature: 1,
		},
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
		async refreshModels(context) {
			const response = await fetch(`${context.baseUrl ?? API_BASE_URL}/models`, {
				signal: context.signal,
				duplex: "half",
				headers: requestHeaders(),
			});
			if (!response.ok) {
				throw new Error(
					`Failed to fetch Lumo models: ${response.status} ${response.statusText}`,
				);
			}
			const { data = [] } = (await response.json()) as LumoModelsListResponse;
			return data
				.filter((model) => !model.archived && model.capabilities?.completion_chat !== false)
				.map((model): ProviderModelConfig => {
					const capabilities = model.capabilities ?? {};
					const input: ("text" | "image")[] =
						capabilities.vision === false ? ["text"] : TEXT_IMAGE;
					const config: ProviderModelConfig = {
						type: "chat",
						id: model.id,
						name: model.name ?? model.id,
						cost: MODEL_COST,
						contextWindow: 99999e9,
						maxTokens: 999999999999e9,
						input,
						reasoning: capabilities.reasoning ?? capabilities.thinking ?? true,
						label: model.description || undefined,
						samplingParams:
							typeof model.default_model_temperature === "number"
								? { temperature: model.default_model_temperature }
								: undefined,
					};
					return config;
				});
		},
		streamSimple: (model, context, options) => {
			if (model.api !== "openai-completions") {
				throw new Error(`Unsupported Lumo API: ${model.api}`);
			}
			return streamLumo(model, context, options);
		},
	});
}
