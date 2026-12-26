import httpx

from app.core.config import GEMINI_NOT_CONFIGURED_MESSAGE, settings

FALLBACK_MODELS = [
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
]


class GeminiError(Exception):
    """Raised when calling the Gemini API fails or is misconfigured."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _call_model(api_key: str, model: str, prompt: str) -> httpx.Response:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }
    with httpx.Client(timeout=25.0) as client:
        return client.post(url, params={"key": api_key}, json=payload)


def generate_json(prompt: str) -> str:
    """Send a prompt to Gemini REST API and return the raw JSON text response.

    If the configured model is temporarily overloaded (503), unavailable (404),
    or times out, automatically tries fast fallback models.
    """
    if not settings.gemini_enabled:
        raise GeminiError(GEMINI_NOT_CONFIGURED_MESSAGE, status_code=503)

    api_key = settings.GEMINI_API_KEY.strip()  # type: ignore[union-attr]
    primary_model = settings.GEMINI_MODEL.strip() or "gemini-flash-lite-latest"

    models_to_try = [primary_model]
    for fallback in FALLBACK_MODELS:
        if fallback not in models_to_try:
            models_to_try.append(fallback)

    last_error: GeminiError | None = None

    for model in models_to_try:
        try:
            response = _call_model(api_key, model, prompt)
        except httpx.TimeoutException:
            last_error = GeminiError(
                f"Gemini model '{model}' timed out. Please try again.",
                status_code=504,
            )
            continue
        except httpx.RequestError as exc:
            raise GeminiError(
                f"Could not connect to Gemini API: {exc}",
                status_code=502,
            ) from exc

        if response.status_code in (404, 503):
            detail = _extract_error_message(response)
            last_error = GeminiError(
                f"Gemini model '{model}' is unavailable ({response.status_code}): {detail}",
                status_code=503,
            )
            continue
        if response.status_code in (400, 401, 403):
            detail = _extract_error_message(response)
            raise GeminiError(
                f"Gemini API rejected the request (check GEMINI_API_KEY / GEMINI_MODEL): {detail}",
                status_code=502,
            )
        if response.status_code == 429:
            raise GeminiError(
                "Gemini API rate limit exceeded. Please wait a moment and try again.",
                status_code=429,
            )
        if response.status_code >= 400:
            detail = _extract_error_message(response)
            raise GeminiError(
                f"Gemini API error ({response.status_code}): {detail}",
                status_code=502,
            )

        data = response.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise GeminiError("Gemini API returned no candidates.", status_code=502)

        parts = (candidates[0].get("content") or {}).get("parts") or []
        text = "".join(part.get("text", "") for part in parts).strip()
        if not text:
            raise GeminiError("Gemini API returned an empty response.", status_code=502)
        return text

    raise last_error or GeminiError("Gemini API request failed.", status_code=502)


def _extract_error_message(response: httpx.Response) -> str:
    try:
        body = response.json()
        return str((body.get("error") or {}).get("message") or response.text)
    except ValueError:
        return response.text[:200]
