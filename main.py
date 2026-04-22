from fastapi import FastAPI, UploadFile, File, Header, HTTPException
from fastapi.staticfiles import StaticFiles
import httpx
from pydantic import BaseModel
from fastapi.responses import StreamingResponse, FileResponse
import json
import os

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")

class SuggestRequest(BaseModel):
    transcript: str
    context_words: int = 600
    prompt_template: str 

class ChatMessage(BaseModel):
    role: str   
    content: str

class ChatRequest(BaseModel):
    messages: list[ChatMessage]  
    system_prompt: str

@app.post("/api/transcribe")
async def transcribe(
    audio: UploadFile = File(...),
    x_groq_api_key: str = Header(...)
):

    audio_bytes = await audio.read()

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {x_groq_api_key}"},
            files={"file": (audio.filename, audio_bytes, audio.content_type)},
            data={
                "model": "whisper-large-v3",
                "response_format": "text",
                "language": "en"
            }
        )
    if response.status_code != 200:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    return {"text": response.text.strip()}

@app.post("/api/suggestions")
async def suggestions(
    request: SuggestRequest,
    x_groq_api_key: str = Header(...)
):
    
    words = request.transcript.split()
    recent = " ".join(words[-request.context_words:])

    prompt = request.prompt_template.replace("{transcript}", recent)

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {x_groq_api_key}",
                "Content-Type": "application/json"
            },
            json={
                "model": "openai/gpt-oss-120b",
                "max_tokens": 1024,
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": prompt}]
            }
        )

    if response.status_code != 200:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    content = response.json()["choices"][0]["message"]["content"]
    
    parsed = json.loads(content)
    return parsed


@app.post("/api/chat")
async def chat(
    body: ChatRequest,
    x_groq_api_key: str = Header(...)
):
    groq_messages = [
        {"role": "system", "content": body.system_prompt},
        *[{"role": m.role, "content": m.content} for m in body.messages]
    ]

    async def stream_response():
        async with httpx.AsyncClient(timeout=60) as client:
            async with client.stream(
                "POST",
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {x_groq_api_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": "openai/gpt-oss-120b",
                    "messages": groq_messages,
                    "max_tokens": 1024,
                    "stream": True
                }
            ) as response:
                async for line in response.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    data = line[6:]  # strip "data: "
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                        delta = chunk["choices"][0]["delta"].get("content", "")
                        if delta:
                            yield delta  # send each word/token to browser
                    except:
                        continue
    print(StreamingResponse(stream_response(), media_type="text/plain"))

    return StreamingResponse(stream_response(), media_type="text/plain")

@app.get("/")
def root():
    return FileResponse("static/index.html")