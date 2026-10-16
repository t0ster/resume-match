"""DeepEval model backed by the repo's OpenAI-compatible gateway (Responses API)."""

import os
from pathlib import Path
from typing import TypeVar, overload, override

from deepeval.models import DeepEvalBaseLLM
from dotenv import load_dotenv
from openai import AsyncOpenAI, OpenAI
from openai.types.responses import ResponseInputParam
from openai.types.shared_params import Reasoning
from pydantic import BaseModel

REPO_ROOT = Path(__file__).resolve().parents[2]
_ = load_dotenv(REPO_ROOT / ".env")

SchemaT = TypeVar("SchemaT", bound=BaseModel)
REASONING: Reasoning = {"effort": "low"}


def user_input(text: str) -> ResponseInputParam:
    # The gateway rejects string input; it requires a message list.
    return [{"role": "user", "content": text}]


class GatewayModel(DeepEvalBaseLLM):
    """Uses GATEWAY_BASE_URL, GATEWAY_API_KEY, and GATEWAY_MODEL from the repo's .env."""

    model_name: str
    client: OpenAI
    async_client: AsyncOpenAI

    def __init__(self, model: str | None = None):
        # The base class keeps an optional `name`; `model_name` is the non-optional copy.
        self.model_name = model or os.environ["GATEWAY_MODEL"]
        base_url, api_key = (
            os.environ["GATEWAY_BASE_URL"],
            os.environ["GATEWAY_API_KEY"],
        )
        self.client = OpenAI(base_url=base_url, api_key=api_key)
        self.async_client = AsyncOpenAI(base_url=base_url, api_key=api_key)
        # The base __init__ takes untyped *args/**kwargs.
        super().__init__(self.model_name)  # pyright: ignore[reportUnknownMemberType]

    @override
    def load_model(self) -> "GatewayModel":
        return self

    @override
    def get_model_name(self) -> str:
        return self.model_name

    @overload
    def generate(
        self, prompt: str, schema: None = None, instructions: str | None = None
    ) -> str: ...
    @overload
    def generate(
        self, prompt: str, schema: type[SchemaT], instructions: str | None = None
    ) -> SchemaT: ...
    @override
    def generate(
        self,
        prompt: str,
        schema: type[SchemaT] | None = None,
        instructions: str | None = None,
    ) -> str | SchemaT:
        if schema is None:
            return self.client.responses.create(
                model=self.model_name,
                store=False,
                reasoning=REASONING,
                instructions=instructions,
                input=user_input(prompt),
            ).output_text
        parsed = self.client.responses.parse(
            model=self.model_name,
            store=False,
            reasoning=REASONING,
            instructions=instructions,
            input=user_input(prompt),
            text_format=schema,
        ).output_parsed
        if parsed is None:
            raise RuntimeError(f"Model returned no {schema.__name__}")
        return parsed

    @overload
    async def a_generate(
        self, prompt: str, schema: None = None, instructions: str | None = None
    ) -> str: ...
    @overload
    async def a_generate(
        self, prompt: str, schema: type[SchemaT], instructions: str | None = None
    ) -> SchemaT: ...
    @override
    async def a_generate(
        self,
        prompt: str,
        schema: type[SchemaT] | None = None,
        instructions: str | None = None,
    ) -> str | SchemaT:
        if schema is None:
            response = await self.async_client.responses.create(
                model=self.model_name,
                store=False,
                reasoning=REASONING,
                instructions=instructions,
                input=user_input(prompt),
            )
            return response.output_text
        parsed_response = await self.async_client.responses.parse(
            model=self.model_name,
            store=False,
            reasoning=REASONING,
            instructions=instructions,
            input=user_input(prompt),
            text_format=schema,
        )
        if parsed_response.output_parsed is None:
            raise RuntimeError(f"Model returned no {schema.__name__}")
        return parsed_response.output_parsed
