const conversationSeed = [
  {
    id: 'rani', name: 'Rani Putri', initials: 'RP', color: 'linear-gradient(145deg,#ffa977,#e86b8b)',
    online: true, time: '10:42', unread: 2, preview: 'Boleh banget! Nanti aku kabarin ya ✨',
    messages: [
      { from: 'them', text: 'Hai! Gimana kabarnya? 😊', time: '10:36' },
      { from: 'me', text: 'Baik banget, Ran! Kamu gimana?', time: '10:38', read: true },
      { from: 'them', text: 'Baik juga! Weekend ini jadi ngopi bareng? ☕', time: '10:40' },
      { from: 'me', text: 'Boleh banget! Nanti aku kabarin ya ✨', time: '10:42', read: true }
    ]
  },
  {
    id: 'dimas', name: 'Dimas Pratama', initials: 'DP', color: 'linear-gradient(145deg,#5fc4cb,#3b7dd9)',
    online: true, time: '09:18', unread: 0, preview: 'Sip, sampai ketemu besok! 🙌',
    messages: [
      { from: 'them', text: 'File presentasinya sudah aku kirim ya.', time: '09:10' },
      { from: 'me', text: 'Oke, sudah aku terima. Makasih!', time: '09:15', read: true },
      { from: 'them', text: 'Sip, sampai ketemu besok! 🙌', time: '09:18' }
    ]
  },
  {
    id: 'salsa', name: 'Salsa Amelia', initials: 'SA', color: 'linear-gradient(145deg,#c088fa,#8065e9)',
    online: true, time: 'Kemarin', unread: 0, preview: 'hahaha iyaaa lucu banget 😂',
    messages: [
      { from: 'them', text: 'hahaha iyaaa lucu banget 😂', time: '20:14' }
    ]
  },
  {
    id: 'bunda', name: 'Bunda ❤️', initials: 'B', color: 'linear-gradient(145deg,#ffbf73,#e9894e)',
    online: false, time: 'Kemarin', unread: 0, preview: 'Jangan lupa makan ya, Nak',
    messages: [
      { from: 'them', text: 'Jangan lupa makan ya, Nak', time: '18:22' },
      { from: 'me', text: 'Iya Bun, nanti aku makan. Bunda juga ya ❤️', time: '18:30', read: true }
    ]
  },
  {
    id: 'tim', name: 'Tim Kreatif 🎨', initials: 'TK', color: 'linear-gradient(145deg,#63cead,#29a994)',
    online: false, time: 'Senin', unread: 0, preview: 'Ayu: sudah aku update di board ya',
    messages: [
      { from: 'them', text: 'Ayu: sudah aku update di board ya', time: '15:20' }
    ]
  }
];

const storageKey = 'aschat-conversations-v1';
const appShell = document.querySelector('.app-shell');
const listEl = document.querySelector('#conversation-list');
const messagesEl = document.querySelector('#messages');
const messageArea = document.querySelector('#message-area');
const input = document.querySelector('#message-input');
const sendButton = document.querySelector('#send-button');
const voiceButton = document.querySelector('#voice-button');
const emojiPicker = document.querySelector('#emoji-picker');
const toastEl = document.querySelector('#toast');

function readConversations() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(stored) && stored.length) {
      return stored.map((item) => {
        const seed = conversationSeed.find((conversation) => conversation.id === item.id);
        if (seed) return { ...seed, ...item, messages: Array.isArray(item.messages) ? item.messages : seed.messages };
        if (item && typeof item.id === 'string' && typeof item.name === 'string') {
          return {
            ...item,
            initials: typeof item.initials === 'string' ? item.initials : item.name.slice(0, 1).toLocaleUpperCase('id'),
            color: typeof item.color === 'string' ? item.color : 'linear-gradient(145deg,#4bc8df,#4473ee)',
            online: Boolean(item.online),
            unread: Number.isFinite(item.unread) ? item.unread : 0,
            preview: typeof item.preview === 'string' ? item.preview : '',
            time: typeof item.time === 'string' ? item.time : '',
            messages: Array.isArray(item.messages) ? item.messages.filter((message) => message && typeof message.text === 'string') : []
          };
        }
        return null;
      }).filter((conversation) => conversation !== null);
    }
  } catch (error) {
    console.warn('Riwayat Aschat tidak dapat dibaca.', error);
  }
  return conversationSeed.map((conversation) => ({ ...conversation, messages: [...conversation.messages] }));
}

let conversations = readConversations();
let activeId = conversations[0]?.id ?? conversationSeed[0].id;
let toastTimer;
let recorder;
let mediaStream;
let recordingChunks = [];
let recordingStartedAt = 0;
let callTimer;
let callSeconds = 0;
let callMuted = false;

const emojiList = ['😀', '😄', '😁', '😂', '🥹', '😊', '😍', '🥰', '😘', '😎', '🤔', '🙌', '👏', '🙏', '✨', '🎉', '❤️', '💙', '🔥', '👍', '☕', '🌸', '😢', '🥳'];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function activeConversation() {
  return conversations.find((conversation) => conversation.id === activeId) ?? conversations[0];
}

function saveConversations() {
  try {
    const safeConversations = conversations.map(({ messages, ...conversation }) => ({
      ...conversation,
      messages: messages.filter((message) => typeof message.text === 'string').slice(-80)
    }));
    localStorage.setItem(storageKey, JSON.stringify(safeConversations));
  } catch (error) {
    console.warn('Riwayat Aschat tidak dapat disimpan.', error);
    showToast('Penyimpanan lokal penuh. Pesan ini hanya tersimpan sementara.');
  }
}

function avatarMarkup(person, extraClass = '') {
  const statusClass = person.online ? ' has-status' : '';
  return `<span class="avatar ${extraClass}${statusClass}" style="--avatar-bg:${escapeHtml(person.color)}"><span class="avatar-initial">${escapeHtml(person.initials)}</span></span>`;
}

function updateAvatar(element, person, extraClass) {
  element.className = `avatar ${extraClass}${person.online ? ' has-status' : ''}`;
  element.style.setProperty('--avatar-bg', person.color);
  element.innerHTML = `<span class="avatar-initial">${escapeHtml(person.initials)}</span>`;
}

function renderList() {
  const query = document.querySelector('#search-input').value.trim().toLocaleLowerCase('id');
  const visible = conversations.filter((conversation) =>
    conversation.name.toLocaleLowerCase('id').includes(query) ||
    (conversation.preview || '').toLocaleLowerCase('id').includes(query)
  );
  if (!visible.length) {
    listEl.innerHTML = '<div class="empty-list">Tidak ada percakapan yang cocok.</div>';
    return;
  }
  listEl.innerHTML = visible.map((conversation) => `
    <button class="conversation-item${conversation.id === activeId ? ' selected' : ''}" role="listitem" data-conversation="${escapeHtml(conversation.id)}">
      ${avatarMarkup(conversation)}
      <span class="conversation-copy">
        <span class="conversation-top"><strong>${escapeHtml(conversation.name)}</strong><span class="conversation-time">${escapeHtml(conversation.time)}</span></span>
        <span class="conversation-bottom"><span class="conversation-preview">${escapeHtml(conversation.preview || 'Belum ada pesan')}</span>${conversation.unread ? `<span class="unread-badge">${conversation.unread}</span>` : ''}</span>
      </span>
    </button>
  `).join('');
}

function renderHeader() {
  const conversation = activeConversation();
  if (!conversation) return;
  updateAvatar(document.querySelector('#header-avatar'), conversation, 'avatar-large');
  document.querySelector('#header-name').textContent = conversation.name;
  const status = document.querySelector('#header-status');
  status.textContent = conversation.online ? 'online sekarang' : 'terakhir dilihat baru-baru ini';
  status.classList.toggle('is-online', conversation.online);
}

function renderMessage(message) {
  const sent = message.from === 'me';
  const time = escapeHtml(message.time || formatTime());
  let content = escapeHtml(message.text || '');
  if (message.audioUrl) {
    content = `<audio class="message-audio" controls src="${message.audioUrl}"></audio>`;
  } else if (message.imageUrl) {
    content = `<img class="message-image" src="${message.imageUrl}" alt="${escapeHtml(message.text || 'Gambar terkirim')}" />`;
  } else {
    content = content.replace(/\n/g, '<br>');
  }
  return `<div class="message-row${sent ? ' sent' : ''}">${sent ? '' : `<span class="message-mini-avatar" style="background:${escapeHtml(activeConversation().color)}">${escapeHtml(activeConversation().initials.slice(0, 1))}</span>`}<div class="message-bubble">${content}<div class="message-meta">${time}${sent ? '<span class="read-check">✓✓</span>' : ''}</div></div></div>`;
}

function renderMessages() {
  const conversation = activeConversation();
  if (!conversation) return;
  messagesEl.innerHTML = conversation.messages.map(renderMessage).join('');
  messageArea.scrollTop = messageArea.scrollHeight;
  renderHeader();
  renderList();
}

function formatTime(date = new Date()) {
  return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

function updatePreview(conversation, message) {
  conversation.preview = message.audioUrl ? '🎙 Voice note' : message.text || '📷 Foto';
  conversation.time = 'Baru saja';
}

function sendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed) return;
  const conversation = activeConversation();
  if (!conversation) return;
  const message = { from: 'me', text: trimmed, time: formatTime(), read: true };
  conversation.messages.push(message);
  updatePreview(conversation, message);
  saveConversations();
  input.value = '';
  input.style.height = 'auto';
  renderMessages();
  input.focus();
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3200);
}

function addConversation() {
  const name = window.prompt('Nama teman untuk memulai chat:');
  if (name === null) return;
  const cleanName = name.trim();
  if (!cleanName) {
    showToast('Nama teman tidak boleh kosong.');
    return;
  }
  const existing = conversations.find((conversation) => conversation.name.toLocaleLowerCase('id') === cleanName.toLocaleLowerCase('id'));
  if (existing) {
    activeId = existing.id;
  } else {
    const initials = cleanName.split(/\s+/).slice(0, 2).map((part) => part[0].toLocaleUpperCase('id')).join('');
    const id = `contact-${Date.now()}`;
    conversations.unshift({
      id, name: cleanName, initials, color: 'linear-gradient(145deg,#4bc8df,#4473ee)',
      online: false, time: 'Baru', unread: 0, preview: 'Percakapan baru', messages: []
    });
    activeId = id;
    saveConversations();
  }
  appShell.classList.add('chat-open');
  renderMessages();
  input.focus();
}

function showCall(type) {
  const conversation = activeConversation();
  if (!conversation) return;
  const overlay = document.querySelector('#call-overlay');
  updateAvatar(document.querySelector('#call-avatar'), conversation, 'call-avatar');
  document.querySelector('#call-name').textContent = conversation.name;
  document.querySelector('#call-label').textContent = type === 'video' ? 'PANGGILAN VIDEO' : 'PANGGILAN SUARA';
  const status = document.querySelector('#call-status');
  status.textContent = 'Demo panggilan Aschat';
  overlay.hidden = false;
  callSeconds = 0;
  clearInterval(callTimer);
  callTimer = setInterval(() => {
    callSeconds += 1;
    const minutes = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const seconds = String(callSeconds % 60).padStart(2, '0');
    status.textContent = `Panggilan demo · ${minutes}:${seconds}`;
  }, 1000);
}

function closeCall() {
  document.querySelector('#call-overlay').hidden = true;
  clearInterval(callTimer);
  callMuted = false;
  document.querySelector('#mute-call').style.background = '';
}

async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showToast('Browser ini belum mendukung rekaman voice note.');
    return;
  }
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordingChunks = [];
    recorder = new MediaRecorder(mediaStream);
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    recorder.addEventListener('stop', () => {
      const duration = Math.max(1, Math.round((Date.now() - recordingStartedAt) / 1000));
      const audioUrl = URL.createObjectURL(new Blob(recordingChunks, { type: recorder.mimeType || 'audio/webm' }));
      const conversation = activeConversation();
      const message = { from: 'me', text: '', audioUrl, time: formatTime(), duration };
      conversation.messages.push(message);
      updatePreview(conversation, { audioUrl });
      renderMessages();
      saveConversations();
      mediaStream?.getTracks().forEach((track) => track.stop());
      mediaStream = null;
      voiceButton.classList.remove('recording');
      voiceButton.setAttribute('aria-label', 'Rekam voice note');
      document.querySelector('#voice-hint').textContent = 'klik ikon mic untuk merekam voice note';
      showToast(`Voice note terkirim · ${duration} detik`);
    }, { once: true });
    recordingStartedAt = Date.now();
    recorder.start();
    voiceButton.classList.add('recording');
    voiceButton.setAttribute('aria-label', 'Selesaikan rekaman');
    document.querySelector('#voice-hint').textContent = 'sedang merekam · klik mic untuk mengirim';
  } catch (error) {
    console.error('Voice note gagal direkam.', error);
    mediaStream?.getTracks().forEach((track) => track.stop());
    mediaStream = null;
    showToast('Mikrofon tidak tersedia. Izinkan akses mikrofon, lalu coba lagi.');
  }
}

function stopRecording() {
  if (recorder?.state === 'recording') recorder.stop();
}

function toggleEmojiPicker() {
  if (emojiPicker.hidden) {
    emojiPicker.innerHTML = emojiList.map((emoji) => `<button type="button" aria-label="Emoji ${emoji}">${emoji}</button>`).join('');
    emojiPicker.hidden = false;
  } else {
    emojiPicker.hidden = true;
  }
}

listEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-conversation]');
  if (!button) return;
  activeId = button.dataset.conversation;
  const conversation = activeConversation();
  conversation.unread = 0;
  appShell.classList.add('chat-open');
  renderMessages();
  saveConversations();
});

document.querySelector('#search-input').addEventListener('input', renderList);
sendButton.addEventListener('click', () => sendMessage(input.value));
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 100)}px`;
});
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage(input.value);
  }
});
document.querySelector('#emoji-button').addEventListener('click', toggleEmojiPicker);
emojiPicker.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  input.setRangeText(button.textContent, start, end, 'end');
  input.focus();
  emojiPicker.hidden = true;
});

voiceButton.addEventListener('click', () => {
  if (recorder?.state === 'recording') stopRecording();
  else startRecording();
});
document.querySelector('#voice-hint').addEventListener('click', () => {
  if (recorder?.state === 'recording') stopRecording();
  else startRecording();
});
document.querySelectorAll('[data-call]').forEach((button) => button.addEventListener('click', () => showCall(button.dataset.call)));
document.querySelector('#end-call').addEventListener('click', closeCall);
document.querySelector('#call-close').addEventListener('click', closeCall);
document.querySelector('#mobile-back').addEventListener('click', () => appShell.classList.remove('chat-open'));
document.querySelector('#mute-call').addEventListener('click', (event) => {
  callMuted = !callMuted;
  event.currentTarget.style.background = callMuted ? '#ffffff35' : '';
  event.currentTarget.setAttribute('aria-label', callMuted ? 'Aktifkan mikrofon' : 'Bisukan mikrofon');
});
document.querySelector('#speaker-call').addEventListener('click', () => showToast('Speaker demo aktif.'));
document.querySelector('[data-action="new-chat"]').addEventListener('click', addConversation);
document.querySelectorAll('[data-action="show-calls"], [data-action="show-contacts"], [data-action="show-settings"], [data-action="conversation-info"], [data-action="attachment"]').forEach((button) => {
  button.addEventListener('click', () => {
    const messages = {
      'show-calls': 'Riwayat panggilan akan tampil di sini.',
      'show-contacts': 'Mulai chat baru untuk menambahkan kontak.',
      'show-settings': 'Pengaturan Aschat akan segera hadir.',
      'conversation-info': 'Percakapan ini tersimpan secara lokal di perangkatmu.',
      'attachment': 'Lampiran foto dan file akan segera hadir.'
    };
    const action = button.dataset.action;
    if (action === 'show-calls') {
      showToast(messages[action]);
    } else {
      showToast(messages[action]);
    }
  });
});
document.querySelector('.filter-button').addEventListener('click', () => {
  const query = document.querySelector('#search-input');
  query.focus();
  query.select();
  showToast('Ketik nama atau pesan untuk mencari percakapan.');
});
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    document.querySelector('#search-input').focus();
  }
  if (event.key === 'Escape') {
    emojiPicker.hidden = true;
    closeCall();
    appShell.classList.remove('chat-open');
  }
});

renderMessages();
