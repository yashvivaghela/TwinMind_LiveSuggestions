let mediaRecorder = null
let audioChunks = []
let isRecording = false
let recordingStart = null
let timerInterval = null
let chunkInterval = null
let transcriptChunks = [] 
let liveText = ''         


const micBtn = document.getElementById('micBtn')
const transcriptBody = document.getElementById('transcriptBody')
const recStatus = document.getElementById('recStatus')
const timerEl = document.getElementById('timer')

micBtn.addEventListener('click', () => {
  isRecording ? stopRecording() : startRecording()
})

async function startRecording() {
    console.log('no audio chunks, returning')
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

    mediaRecorder = new MediaRecorder(stream)
    audioChunks = []

    mediaRecorder.ondataavailable = e => {
      if (e.data.size > 0) audioChunks.push(e.data)
    }

    mediaRecorder.onstop = handleAudioChunk

    mediaRecorder.start()
    isRecording = true
    startSuggestInterval()

    updateUI(true)
    startTimer()

    chunkInterval = setInterval(cycleChunk, 30000)

  } catch (err) {
    alert('Microphone error: ' + err.message)
  }
}

function stopRecording() {
  isRecording = false
  clearInterval(chunkInterval)
  clearInterval(timerInterval)
  
  stopSuggestInterval()
  

  if (mediaRecorder && mediaRecorder.state === 'recording') {
    
    mediaRecorder.stop()
  }

  mediaRecorder?.stream.getTracks().forEach(t => t.stop())
  updateUI(false)
}

function cycleChunk() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop() 
  }
}

async function handleAudioChunk() {
  if (audioChunks.length === 0) return

  const blob = new Blob(audioChunks, { type: 'audio/webm' })
  audioChunks = [] 

  if (isRecording) {
    mediaRecorder.start()
  }


  try {
    const formData = new FormData()
    formData.append('audio', blob, 'chunk.webm')

    const res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'x-groq-api-key': getApiKey() },
      body: formData
    })

    const data = await res.json()

    if (data.text) {
      if (liveText) {
        transcriptChunks.push({ text: liveText, time: new Date() })
        liveText = ''
      }
      liveText = data.text
      
      renderTranscript()
      console.log("AAA")
      fetchSuggestions()
    }
  } catch (err) {
    console.error('Transcription error:', err)
  }
}

function renderTranscript() {
  transcriptBody.innerHTML = ''

  if (transcriptChunks.length === 0 && !liveText) {
    transcriptBody.innerHTML = '<div class="empty-state">Press start to begin recording</div>'
    return
  }

  transcriptChunks.forEach(chunk => {
    const div = document.createElement('div')
    div.className = 'chunk'
    div.innerHTML = `
      <div class="chunk-time">${formatTime(chunk.time)}</div>
      <div class="chunk-text">${chunk.text}</div>
    `
    transcriptBody.appendChild(div)
  })
  if (liveText) {
    const div = document.createElement('div')
    div.className = 'chunk live'
    div.innerHTML = `
      <div class="chunk-time">live ●</div>
      <div class="chunk-text">${liveText}</div>
    `
    transcriptBody.appendChild(div)
  }

  transcriptBody.scrollTop = transcriptBody.scrollHeight
}

function updateUI(recording) {
  micBtn.className = 'mic-btn ' + (recording ? 'recording' : 'idle')
  micBtn.textContent = recording ? '⏹ Stop' : '🎙 Start'
  recStatus.textContent = recording ? '●  recording' : '●  idle'
  recStatus.style.color = recording ? '#16a34a' : '#555'
  timerEl.style.display = recording ? 'inline' : 'none'
}

function startTimer() {
  recordingStart = Date.now()
  clearInterval(timerInterval)
  timerInterval = setInterval(() => {
    const sec = Math.floor((Date.now() - recordingStart) / 1000)
    const m = String(Math.floor(sec / 60)).padStart(2, '0')
    const s = String(sec % 60).padStart(2, '0')
    timerEl.textContent = `${m}:${s}`
  }, 1000)
}

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

let suggestionBatches = []  
let activeSuggestionId = null
let suggestInterval = null

const suggestBody = document.getElementById('suggestBody')
const suggestEmpty = document.getElementById('suggestEmpty')
const refreshBtn = document.getElementById('refreshBtn')

const TYPE_LABELS = {
  question: '❓ Question to ask',
  answer: '✅ Answer',
  talking_point: '💬 Talking point',
  fact_check: '🔎 Fact check',
  clarify: '🔆 Clarify'
}

async function fetchSuggestions() {
  const fullText = getFullTranscript()
  if (fullText.split(' ').length < 5) return

  showSkeletons()

  try {
    const res = await fetch('/api/suggestions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-groq-api-key': getApiKey()
      },
      body: JSON.stringify({
        transcript: fullText,
        context_words: settings.suggestCtx,  
        prompt_template: settings.suggestPrompt  
      })
    })

    const data = await res.json()
    const items = data.suggestions || []

    if (items.length > 0) {
      items.forEach((item, i) => {
        item.id = `s_${Date.now()}_${i}`
      })

      suggestionBatches.push({ time: new Date(), items })
      renderSuggestions()
    }

  } catch (err) {
    console.error('Suggestions error:', err)
  } finally {
    removeSkeletons()
  }
}

function renderSuggestions() {
  suggestBody.innerHTML = ''

  if (suggestionBatches.length === 0) {
    suggestBody.appendChild(suggestEmpty)
    return
  }

  ;[...suggestionBatches].reverse().forEach((batch, i) => {
    const batchEl = document.createElement('div')

    const label = document.createElement('div')
    label.className = 'batch-label'
    label.textContent = i === 0
      ? `Latest · ${formatTime(batch.time)}`
      : formatTime(batch.time)
    batchEl.appendChild(label)

    batch.items.forEach(item => {
      const card = document.createElement('div')
      card.className = `suggestion-card type-${item.type}${activeSuggestionId === item.id ? ' active' : ''}`
      card.innerHTML = `
        <div class="card-type">${TYPE_LABELS[item.type] || item.type}</div>
        <div class="card-preview">${item.preview}</div>
      `
      card.addEventListener('click', () => handleSuggestionClick(item))
      batchEl.appendChild(card)
    })

    suggestBody.appendChild(batchEl)
  })
}

function showSkeletons() {
  removeSkeletons()
  const container = document.createElement('div')
  container.id = 'skeletons'
  for (let i = 0; i < 3; i++) {
    const sk = document.createElement('div')
    sk.className = 'skeleton'
    container.appendChild(sk)
  }
  suggestBody.insertBefore(container, suggestBody.firstChild)
}

function removeSkeletons() {
  document.getElementById('skeletons')?.remove()
}

function getFullTranscript() {
  return [...transcriptChunks.map(c => c.text), liveText]
    .filter(Boolean)
    .join('\n\n')
}

function handleSuggestionClick(item) {
  activeSuggestionId = item.id
  renderSuggestions()
  // sendChatMessage will be wired in Step 7
  console.log('clicked:', item)
}


refreshBtn.addEventListener('click', fetchSuggestions)

function startSuggestInterval() {
  refreshBtn.disabled = false
  suggestInterval = setInterval(fetchSuggestions, 30000)
}

function stopSuggestInterval() {
  refreshBtn.disabled = true
  clearInterval(suggestInterval)
}


let chatMessages = [] 
let chatLoading = false

const chatMessagesEl = document.getElementById('chatMessages')
const chatInput = document.getElementById('chatInput')
const sendBtn = document.getElementById('sendBtn')
const chatCount = document.getElementById('chatCount')

chatInput.addEventListener('input', () => {
  sendBtn.disabled = !chatInput.value.trim()

  chatInput.style.height = 'auto'
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px'
})

chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (!sendBtn.disabled) submitChat()
  }
})

sendBtn.addEventListener('click', submitChat)

function submitChat() {
  const text = chatInput.value.trim()
  if (!text || chatLoading) return

  chatInput.value = ''
  chatInput.style.height = 'auto'
  sendBtn.disabled = true

  sendChatMessage(text)
}
async function sendChatMessage(text) {
  if (chatLoading) return
  chatLoading = true

  chatMessages.push({ role: 'user', content: text, time: new Date() })
  const assistantMsg = { role: 'assistant', content: '', time: new Date() }
  chatMessages.push(assistantMsg)

  renderChat()
  showTypingIndicator()

  const apiMessages = chatMessages
    .filter(m => m.content)
    .map(m => ({ role: m.role, content: m.content }))


  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-groq-api-key': getApiKey()
      },
      body: JSON.stringify({
        messages: apiMessages,
        system_prompt: settings.chatPrompt.replace('{transcript}', getFullTranscript())
      })
    })

    removeTypingIndicator()
     const assistantDiv = document.createElement('div')
    assistantDiv.className = 'chat-msg assistant'
    assistantDiv.innerHTML = `
      <div class="msg-role">Assistant</div>
      <div class="msg-bubble"></div>
      <div class="msg-time">${formatTime(assistantMsg.time)}</div>
    `
    chatMessagesEl.appendChild(assistantDiv)
    const bubble = assistantDiv.querySelector('.msg-bubble')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = decoder.decode(value)
      assistantMsg.content += chunk
      bubble.innerHTML = formatMarkdown(assistantMsg.content)
      chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight
    }

  } catch (err) {
    removeTypingIndicator()
    assistantMsg.content = '⚠ Error: ' + err.message
    renderChat()
  }

  chatCount.textContent = chatMessages.length + ' messages'
  chatLoading = false
  chatInput.focus()
}

function renderChat() {
  chatMessagesEl.innerHTML = ''

  if (chatMessages.length === 0) {
    chatMessagesEl.innerHTML = `
      <div class="empty-state" style="height:100%">
        Click a suggestion or type a question
      </div>`
    return
  }

  chatMessages.forEach(msg => {
    if (!msg.content) return
    const div = document.createElement('div')
    div.className = `chat-msg ${msg.role}`
    div.innerHTML = `
      <div class="msg-role">${msg.role === 'user' ? 'You' : 'Assistant'}</div>
      <div class="msg-bubble">${formatMarkdown(msg.content)}</div>
      <div class="msg-time">${formatTime(msg.time)}</div>
    `
    chatMessagesEl.appendChild(div)
  })

  chatCount.textContent = chatMessages.length + ' messages'
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight
}
function showTypingIndicator() {
  removeTypingIndicator()
  const msg = document.createElement('div')
  msg.className = 'chat-msg assistant'
  msg.id = 'typingIndicator'
  msg.innerHTML = `
    <div class="typing-indicator">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>`
  chatMessagesEl.appendChild(msg)
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight
}

function removeTypingIndicator() {
  document.getElementById('typingIndicator')?.remove()
}

function formatMarkdown(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>')
}

function handleSuggestionClick(item) {
  activeSuggestionId = item.id
  renderSuggestions()

  const expandedPrompt = settings.expandPrompt
    .replace('{type}', item.type.toUpperCase())
    .replace('{preview}', item.preview)
    .replace('{transcript}', getFullTranscript())

  sendChatMessage(item.preview, expandedPrompt)
}


const DEFAULTS = {
  apiKey: '',
  interval: 30,
  suggestCtx: 600,
  chatCtx: 1500,
  suggestPrompt: `You are an expert meeting copilot. Analyze this conversation and return exactly 3 suggestions.

TRANSCRIPT:
{transcript}

Rules:
- Each suggestion must be a DIFFERENT type from: question, answer, talking_point, fact_check, clarify
- "question" = a smart question to ask the other party
- "answer" = a direct answer to a question just asked
- "talking_point" = a relevant point the speaker could raise
- "fact_check" = verify or challenge a factual claim made
- "clarify" = something ambiguous that needs clarification
- You MUST pick 3 DIFFERENT types from the 5 available that is question,answer,talking_point,fact_check,clarify.
- Use fact_check when numbers or claims are made
- Use clarify when someone or something is ambiguous
- Preview should be 10-25 words and useful even without clicking


Return ONLY valid JSON:
{
  "suggestions": [
    {"type": "question", "preview": "..."},
    {"type": "answer", "preview": "..."},
    {"type": "talking_point", "preview": "..."}
  ]
}`,
  chatPrompt: `You are TwinMind, an expert AI meeting copilot.

MEETING TRANSCRIPT:
{transcript}

Answer the user's question directly and concisely.
Be specific to what was actually discussed.
If something wasn't in the transcript, say so but still try to help.`,

expandPrompt: `You are an expert meeting copilot. A user clicked this suggestion during a live meeting.

SUGGESTION CLICKED:
[{type}] {preview}

FULL TRANSCRIPT:
{transcript}

Provide a thorough, well-structured, detailed response. Be specific to what was discussed. Use **bold** for key terms. Be direct and actionable.`
}

let settings = { ...DEFAULTS }

function getApiKey() { return settings.apiKey }

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('tm_settings') || '{}')
    settings = { ...DEFAULTS, ...saved }
  } catch {
    settings = { ...DEFAULTS }
  }
}

function saveSettings() {
  settings.apiKey = document.getElementById('inputApiKey').value.trim()
  settings.interval = parseInt(document.getElementById('inputInterval').value) || 30
  settings.suggestCtx = parseInt(document.getElementById('inputSuggestCtx').value) || 600
  settings.chatCtx = parseInt(document.getElementById('inputChatCtx').value) || 1500
  settings.suggestPrompt = document.getElementById('inputSuggestPrompt').value
  settings.expandPrompt = document.getElementById('inputExpandPrompt').value
  settings.chatPrompt = document.getElementById('inputChatPrompt').value

  localStorage.setItem('tm_settings', JSON.stringify(settings))
  closeModal()

  showToast('Settings saved')
}

function openModal() {
  document.getElementById('inputApiKey').value = settings.apiKey
  document.getElementById('inputInterval').value = settings.interval
  document.getElementById('inputSuggestCtx').value = settings.suggestCtx
  document.getElementById('inputChatCtx').value = settings.chatCtx
  document.getElementById('inputSuggestPrompt').value = settings.suggestPrompt
  document.getElementById('inputChatPrompt').value = settings.chatPrompt
  document.getElementById('inputExpandPrompt').value = settings.expandPrompt
  document.getElementById('settingsModal').classList.remove('hidden')
}

function closeModal() {
  document.getElementById('settingsModal').classList.add('hidden')
}

document.getElementById('settingsBtn').addEventListener('click', openModal)
document.getElementById('closeSettings').addEventListener('click', closeModal)
document.getElementById('saveSettings').addEventListener('click', saveSettings)
document.getElementById('resetSettings').addEventListener('click', () => {
  settings = { ...DEFAULTS }
  openModal() 
})

document.getElementById('settingsModal').addEventListener('click', e => {
  if (e.target === document.getElementById('settingsModal')) closeModal()
})

function showToast(msg) {
  let toast = document.getElementById('toast')
  if (!toast) {
    toast = document.createElement('div')
    toast.id = 'toast'
    document.body.appendChild(toast)
  }
  toast.textContent = msg
  toast.classList.add('show')
  setTimeout(() => toast.classList.remove('show'), 2500)
}

loadSettings()

if (!settings.apiKey) {
  openModal()
}

document.getElementById('exportBtn').addEventListener('click', exportSession)

function exportSession() {
  const session = {
    exported_at: new Date().toISOString(),
    transcript: transcriptChunks.map(c => ({
      time: formatTime(c.time),
      text: c.text
    })),
    suggestion_batches: suggestionBatches.map(b => ({
      time: formatTime(b.time),
      suggestions: b.items.map(i => ({
        type: i.type,
        preview: i.preview
      }))
    })),
    chat: chatMessages
      .filter(m => m.content && m.content.trim())
      .map(m => ({
        time: formatTime(m.time),
        role: m.role,
        content: m.content
      }))
  }

  const blob = new Blob(
    [JSON.stringify(session, null, 2)],
    { type: 'application/json' }
  )
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `twinmind-${new Date().toISOString().slice(0,10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  showToast('Session exported')
}