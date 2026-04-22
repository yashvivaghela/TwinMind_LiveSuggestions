# TwinMind_LiveSuggestions
## Setup

```bash
git clone https://github.com/yashvivaghela/TwinMind_LiveSuggestions.git
cd TwinMind_LiveSuggestions
python -m venv venv
source venv/bin/activate    
pip install -r requirements.txt
uvicorn main:app --reload
```

Open `http://localhost:8000`, paste your Groq API key in Settings, and click the mic.


## Stack
Backend: FastAPI

Frontend: HTML/CSS/JS

## Prompt Strategy
- The suggestion prompt was the part I spent the most time on. Early versions kept returning three answers every single time regardless of context — not useful. Added explicit rules forcing the model to pick from five different types:

    `question` — something worth asking the other party

    `answer` — a direct answer to a question just raised

    `talking_point` — a relevant point the speaker could raise

    `fact_check` — verify or challenge a claim that was made

    `clarify` — something ambiguous that needs clarification

- The preview is kept to 10-25 words deliberately. The idea is it should be useful even if you never click it  you're in a live meeting and don't always have time to open a full answer.

- For suggestion context I trim to the last 600 words on the backend. Sending the full transcript every 30 seconds would be wasteful and slower recent context is what matters for suggestions anyway.

- For chat I send the full transcript as context but trim based on a configurable word limit. When a suggestion is clicked the model gets a different, more detailed prompt that includes the suggestion type and preview explicitly so it knows to give a thorough answer rather than a quick one.

## Settings
Everything is configurable from the settings modal:

- Suggestion prompt
- Expanded answer prompt (on suggestion click)
- Chat system prompt
- Suggestion refresh interval
- Context window size for suggestions
- Context window size for chat

## Live Link
https://twin-mind-live-suggestions-1--yashvivaghela.replit.app/

