import { createClient } from '@supabase/supabase-js';

async function initialize() {
  const config = import.meta.env;
  const appShell = document.querySelector('.app-shell');
  const authScreen = document.querySelector('#auth-screen');
  const demoBanner = document.querySelector('#demo-banner');
  const statusStrip = document.querySelector('.status-strip');

  if (!config.VITE_SUPABASE_URL || !config.VITE_SUPABASE_ANON_KEY) {
    appShell.hidden = false;
    demoBanner.hidden = false;
    statusStrip.hidden = true;
    document.querySelector('#signout-button').hidden = true;
    await import('../app.js');
    return;
  }

  const supabase = createClient(config.VITE_SUPABASE_URL, config.VITE_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
  });
  const listEl = document.querySelector('#conversation-list');
  const messagesEl = document.querySelector('#messages');
  const messageArea = document.querySelector('#message-area');
  const input = document.querySelector('#message-input');
  const emojiPicker = document.querySelector('#emoji-picker');
  const toastEl = document.querySelector('#toast');
  const authStatus = document.querySelector('#auth-status');
  const emailForm = document.querySelector('#email-form');
  const nameField = document.querySelector('#name-field');
  const statusListEl = document.querySelector('#status-list');
  const statusComposer = document.querySelector('#status-composer');
  const statusForm = document.querySelector('#status-form');
  const statusFormMessage = document.querySelector('#status-form-message');
  const statusViewer = document.querySelector('#status-viewer');
  const statusImage = document.querySelector('#status-image');
  const statusVideo = document.querySelector('#status-video');
  const statusViewerText = document.querySelector('#status-viewer-text');
  const colors = [
    'linear-gradient(145deg,#ffa977,#e86b8b)',
    'linear-gradient(145deg,#5fc4cb,#3b7dd9)',
    'linear-gradient(145deg,#c088fa,#8065e9)',
    'linear-gradient(145deg,#ffbf73,#e9894e)',
    'linear-gradient(145deg,#63cead,#29a994)'
  ];
  const emojiList = ['😀', '😄', '😁', '😂', '🥹', '😊', '😍', '🥰', '😘', '😎', '🤔', '🙌', '👏', '🙏', '✨', '🎉', '❤️', '💙', '🔥', '👍', '☕', '🌸', '😢', '🥳'];

  let user;
  let conversations = [];
  let activeId = null;
  let messages = [];
  let toastTimer;
  let messageChannel;
  let statusChannel;
  let statusGroups = [];
  let currentStatusGroup;
  let currentStatusIndex = 0;
  let signalChannels = [];
  let recorder;
  let recordingStream;
  let recordingChunks = [];
  let recordingConversationId;
  let recordingStartedAt;
  let callState;
  let authMode = 'signin';
  const earlyCallCandidates = new Map();

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function displayInitials(name = '') {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toLocaleUpperCase('id') || '?';
  }

  function formatTime(value = new Date()) {
    return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
  }

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3600);
  }

  function authMessage(message, isError = false) {
    authStatus.textContent = message;
    authStatus.classList.toggle('error', isError);
  }

  function activeConversation() {
    return conversations.find((conversation) => conversation.id === activeId);
  }

  function setAuthView(isAuthenticated) {
    authScreen.hidden = isAuthenticated;
    appShell.hidden = !isAuthenticated;
    demoBanner.hidden = true;
  }

  function updateAuthMode() {
    const registering = authMode === 'signup';
    nameField.hidden = !registering;
    document.querySelector('#display-name').required = registering;
    const passwordInput = document.querySelector('#password');
    passwordInput.autocomplete = registering ? 'new-password' : 'current-password';
    passwordInput.minLength = registering ? 8 : 1;
    document.querySelector('#email-submit').textContent = registering ? 'Buat akun' : 'Masuk';
    document.querySelector('#toggle-auth-mode').textContent = registering
      ? 'Sudah punya akun? Masuk'
      : 'Belum punya akun? Daftar';
    authMessage('');
  }

  async function submitEmailAuth(event) {
    event.preventDefault();
    const email = document.querySelector('#email-address').value.trim().toLocaleLowerCase('en-US');
    const password = document.querySelector('#password').value;
    const displayName = document.querySelector('#display-name').value.trim();
    const button = document.querySelector('#email-submit');
    button.disabled = true;
    authMessage(authMode === 'signup' ? 'Membuat akun...' : 'Masuk ke Aschat...');
    const result = authMode === 'signup'
      ? await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName },
          emailRedirectTo: `${window.location.origin}${window.location.pathname}`
        }
      })
      : await supabase.auth.signInWithPassword({ email, password });
    button.disabled = false;
    if (result.error) {
      console.error('Autentikasi email gagal.', result.error);
      authMessage(`Gagal ${authMode === 'signup' ? 'mendaftar' : 'masuk'}: ${result.error.message}`, true);
      return;
    }
    if (authMode === 'signup' && !result.data.session) {
      authMode = 'signin';
      updateAuthMode();
      authMessage('Akun dibuat. Periksa email untuk verifikasi, lalu masuk dengan kata sandi.');
    }
  }

  function renderAvatar(element, person, extraClass = '') {
    element.className = `avatar ${extraClass}`;
    element.style.setProperty('--avatar-bg', person.color || colors[0]);
    element.innerHTML = `<span class="avatar-initial">${escapeHtml(displayInitials(person.name))}</span>`;
  }

  function renderList() {
    const query = document.querySelector('#search-input').value.trim().toLocaleLowerCase('id');
    const visible = conversations.filter((conversation) =>
      conversation.name.toLocaleLowerCase('id').includes(query) ||
      conversation.preview.toLocaleLowerCase('id').includes(query)
    );
    if (!visible.length) {
      listEl.innerHTML = `<div class="empty-list">${query ? 'Tidak ada percakapan yang cocok.' : 'Belum ada chat. Mulai chat baru dengan nomor Aschat temanmu.'}</div>`;
      return;
    }
    listEl.innerHTML = visible.map((conversation) => `
      <button class="conversation-item${conversation.id === activeId ? ' selected' : ''}" role="listitem" data-conversation="${escapeHtml(conversation.id)}">
        <span class="avatar" style="--avatar-bg:${escapeHtml(conversation.color)}"><span class="avatar-initial">${escapeHtml(displayInitials(conversation.name))}</span></span>
        <span class="conversation-copy">
          <span class="conversation-top"><strong>${escapeHtml(conversation.name)}</strong><span class="conversation-time">${escapeHtml(conversation.time)}</span></span>
          <span class="conversation-bottom"><span class="conversation-preview">${escapeHtml(conversation.preview || 'Belum ada pesan')}</span></span>
        </span>
      </button>
    `).join('');
  }

  function renderStatuses() {
    if (!user) {
      statusListEl.innerHTML = '<p class="status-empty">Masuk untuk melihat status.</p>';
      return;
    }
    const ownGroup = statusGroups.find((group) => group.userId === user.id);
    const ownStatus = ownGroup?.items.length > 0;
    const ownName = user.user_metadata?.display_name || 'Saya';
    const ownButton = `
      <button type="button" class="status-user" data-status-owner="${escapeHtml(user.id)}" role="listitem" aria-label="${ownStatus ? 'Lihat status saya' : 'Buat status'}">
        <span class="status-avatar${ownStatus ? ' has-stories' : ''}">${escapeHtml(displayInitials(ownName).slice(0, 1))}<span class="status-add-mark" aria-hidden="true">+</span></span>
        <span class="status-name">Status saya</span>
      </button>`;
    const peerButtons = statusGroups.filter((group) => group.userId !== user.id).map((group) => `
      <button type="button" class="status-user" data-status-owner="${escapeHtml(group.userId)}" role="listitem" aria-label="Lihat status ${escapeHtml(group.name)}">
        <span class="status-avatar has-stories" style="background:${escapeHtml(group.color)}">${escapeHtml(displayInitials(group.name).slice(0, 1))}</span>
        <span class="status-name">${escapeHtml(group.name)}</span>
      </button>`).join('');
    statusListEl.innerHTML = ownButton + peerButtons;
  }

  async function loadStatuses() {
    if (!user) return;
    const { data, error } = await supabase
      .from('statuses')
      .select('id, user_id, content, media_path, media_type, created_at, expires_at')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: true });
    if (error) {
      console.error('Status tidak dapat dimuat.', error);
      toast(`Status gagal dimuat: ${error.message}`);
      return;
    }
    const groups = new Map();
    for (const status of data || []) {
      let group = groups.get(status.user_id);
      if (!group) {
        const peer = conversations.find((conversation) => conversation.peerId === status.user_id);
        group = {
          userId: status.user_id,
          name: status.user_id === user.id
            ? user.user_metadata?.display_name || 'Saya'
            : peer?.name || 'Teman Aschat',
          color: peer?.color || colors[0],
          items: []
        };
        groups.set(status.user_id, group);
      }
      group.items.push(status);
    }
    statusGroups = [...groups.values()];
    renderStatuses();
  }

  function openStatusComposer() {
    statusForm.reset();
    statusFormMessage.textContent = '';
    statusFormMessage.classList.remove('error');
    statusComposer.hidden = false;
    document.querySelector('#status-text').focus();
  }

  function closeStatusComposer() {
    statusComposer.hidden = true;
    statusForm.reset();
    statusFormMessage.textContent = '';
    statusFormMessage.classList.remove('error');
  }

  function closeStatusViewer() {
    statusVideo.pause();
    statusVideo.removeAttribute('src');
    statusVideo.load();
    statusImage.removeAttribute('src');
    statusViewer.hidden = true;
    currentStatusGroup = null;
  }

  async function renderCurrentStatus() {
    const status = currentStatusGroup?.items[currentStatusIndex];
    if (!status) return;
    statusImage.hidden = true;
    statusVideo.hidden = true;
    statusViewerText.hidden = true;
    statusImage.removeAttribute('src');
    statusVideo.pause();
    statusVideo.removeAttribute('src');
    statusVideo.load();
    document.querySelector('#status-author').textContent = currentStatusGroup.name;
    document.querySelector('#status-time').textContent = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(new Date(status.created_at));
    document.querySelector('#status-position').textContent =
      `${currentStatusIndex + 1} dari ${currentStatusGroup.items.length}`;
    document.querySelector('#status-previous').disabled = currentStatusIndex === 0;
    document.querySelector('#status-next').textContent =
      currentStatusIndex === currentStatusGroup.items.length - 1 ? 'Selesai' : 'Berikutnya';
    if (status.content) {
      statusViewerText.textContent = status.content;
      statusViewerText.hidden = false;
    }
    if (!status.media_path) return;
    const { data, error } = await supabase.storage
      .from('aschat-status')
      .createSignedUrl(status.media_path, 300);
    if (error) {
      console.error('Media status tidak dapat dibuka.', error);
      toast(`Media status gagal dimuat: ${error.message}`);
      return;
    }
    if (status.media_type.startsWith('video/')) {
      statusVideo.src = data.signedUrl;
      statusVideo.hidden = false;
    } else {
      statusImage.src = data.signedUrl;
      statusImage.hidden = false;
    }
  }

  async function openStatusViewer(ownerId) {
    currentStatusGroup = statusGroups.find((group) => group.userId === ownerId);
    if (!currentStatusGroup) return;
    currentStatusIndex = 0;
    statusViewer.hidden = false;
    await renderCurrentStatus();
  }

  async function submitStatus(event) {
    event.preventDefault();
    const content = document.querySelector('#status-text').value.trim();
    const file = document.querySelector('#status-file').files[0];
    const allowedTypes = new Map([
      ['image/jpeg', 'jpg'],
      ['image/png', 'png'],
      ['image/webp', 'webp'],
      ['image/gif', 'gif'],
      ['video/mp4', 'mp4'],
      ['video/webm', 'webm']
    ]);
    if (!content && !file) {
      statusFormMessage.textContent = 'Tulis teks atau pilih foto/video.';
      statusFormMessage.classList.add('error');
      return;
    }
    if (file && !allowedTypes.has(file.type)) {
      statusFormMessage.textContent = 'Format media tidak didukung. Pilih JPG, PNG, WebP, GIF, MP4, atau WebM.';
      statusFormMessage.classList.add('error');
      return;
    }
    if (file && file.size > 20 * 1024 * 1024) {
      statusFormMessage.textContent = 'Ukuran foto atau video maksimal 20 MB.';
      statusFormMessage.classList.add('error');
      return;
    }
    const button = document.querySelector('#status-submit');
    button.disabled = true;
    statusFormMessage.textContent = 'Membagikan status...';
    statusFormMessage.classList.remove('error');
    const id = crypto.randomUUID();
    let mediaPath = null;
    if (file) {
      mediaPath = `${user.id}/${id}.${allowedTypes.get(file.type)}`;
      const { error: uploadError } = await supabase.storage
        .from('aschat-status')
        .upload(mediaPath, file, { contentType: file.type, upsert: false });
      if (uploadError) {
        console.error('Media status tidak dapat diunggah.', uploadError);
        button.disabled = false;
        statusFormMessage.textContent = `Gagal mengunggah media: ${uploadError.message}`;
        statusFormMessage.classList.add('error');
        return;
      }
    }
    const { error } = await supabase.from('statuses').insert({
      id,
      user_id: user.id,
      content: content || null,
      media_path: mediaPath,
      media_type: file?.type || null
    });
    if (error) {
      console.error('Status tidak dapat disimpan.', error);
      if (mediaPath) {
        const { error: cleanupError } = await supabase.storage.from('aschat-status').remove([mediaPath]);
        if (cleanupError) console.error('Media status sementara gagal dibersihkan.', cleanupError);
      }
      button.disabled = false;
      statusFormMessage.textContent = `Gagal membagikan status: ${error.message}`;
      statusFormMessage.classList.add('error');
      return;
    }
    button.disabled = false;
    closeStatusComposer();
    await loadStatuses();
    toast('Status dibagikan dan akan hilang setelah 24 jam.');
  }

  function renderHeader() {
    const conversation = activeConversation();
    const name = document.querySelector('#header-name');
    const status = document.querySelector('#header-status');
    const avatar = document.querySelector('#header-avatar');
    const controls = document.querySelectorAll('[data-call]');
    if (!conversation) {
      name.textContent = 'Pilih percakapan';
      status.textContent = 'Chat terenkripsi antar akun Aschat';
      avatar.innerHTML = '';
      controls.forEach((button) => { button.disabled = true; });
      return;
    }
    renderAvatar(avatar, conversation, 'avatar-large');
    name.textContent = conversation.name;
    status.textContent = 'Akun Aschat';
    controls.forEach((button) => { button.disabled = false; });
  }

  function renderMessages() {
    messagesEl.innerHTML = messages.map((message) => {
      const sent = message.sender_id === user.id;
      const body = message.audio_url
        ? `<audio class="message-audio" controls preload="none" src="${escapeHtml(message.audio_url)}"></audio>`
        : escapeHtml(message.body).replace(/\n/g, '<br>');
      const peer = activeConversation();
      return `<div class="message-row${sent ? ' sent' : ''}">${sent ? '' : `<span class="message-mini-avatar" style="background:${escapeHtml(peer?.color || colors[0])}">${escapeHtml(displayInitials(peer?.name).slice(0, 1))}</span>`}<div class="message-bubble">${body}<div class="message-meta">${formatTime(message.created_at)}${sent ? '<span class="read-check">✓✓</span>' : ''}</div></div></div>`;
    }).join('');
    messageArea.scrollTop = messageArea.scrollHeight;
  }

  async function loadMessages(conversationId) {
    if (!conversationId || conversationId !== activeId) return;
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, body, audio_path, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(150);
    if (error) {
      console.error('Pesan tidak dapat dimuat.', error);
      toast(`Pesan gagal dimuat: ${error.message}`);
      return;
    }
    const rows = data || [];
    messages = await Promise.all(rows.map(async (message) => {
      if (!message.audio_path) return message;
      const { data: signed, error: signedError } = await supabase.storage
        .from('aschat-voice').createSignedUrl(message.audio_path, 3600);
      if (signedError) {
        console.error('Voice note tidak dapat dibuka.', signedError);
        return message;
      }
      return { ...message, audio_url: signed.signedUrl };
    }));
    renderMessages();
  }

  async function subscribeToMessages(conversationId) {
    if (messageChannel) await supabase.removeChannel(messageChannel);
    if (!conversationId) return;
    messageChannel = supabase.channel(`messages:${conversationId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'messages',
        filter: `conversation_id=eq.${conversationId}`
      }, () => {
        void loadMessages(conversationId);
        void loadConversations(false);
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          toast('Koneksi realtime terputus. Periksa jaringan lalu muat ulang.');
        }
      });
  }

  async function subscribeToCallSignals() {
    const desiredIds = new Set(conversations.map((conversation) => conversation.id));
    const removed = signalChannels.filter((item) => !desiredIds.has(item.id));
    await Promise.all(removed.map((item) => supabase.removeChannel(item.channel)));
    signalChannels = signalChannels.filter((channel) => !removed.includes(channel));
    const subscribedIds = new Set(signalChannels.map((item) => item.id));
    for (const conversation of conversations) {
      if (subscribedIds.has(conversation.id)) continue;
      const channel = supabase.channel(`signals:${conversation.id}`)
        .on('postgres_changes', {
          event: 'INSERT', schema: 'public', table: 'call_signals',
          filter: `conversation_id=eq.${conversation.id}`
        }, ({ new: signal }) => {
          if (signal.recipient_id === user.id) void handleCallSignal(signal);
        })
        .subscribe();
      signalChannels.push({ id: conversation.id, channel });
    }
  }

  function subscribeToStatuses() {
    if (statusChannel) return;
    statusChannel = supabase.channel('status-updates')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'statuses'
      }, () => {
        void loadStatuses();
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          toast('Koneksi Status terputus. Muat ulang untuk memperbarui.');
        }
      });
  }

  async function loadConversations(selectFirst = true) {
    const { data, error } = await supabase.rpc('get_my_conversations');
    if (error) {
      console.error('Daftar chat tidak dapat dimuat.', error);
      toast(`Chat online belum siap: ${error.message}`);
      return;
    }
    conversations = (data || []).map((row, index) => ({
      id: row.conversation_id,
      peerId: row.peer_id,
      name: row.peer_name || 'Teman Aschat',
      preview: row.last_message || '',
      time: row.last_message_at ? formatTime(row.last_message_at) : '',
      color: colors[index % colors.length]
    }));
    if (!activeId || !conversations.some((conversation) => conversation.id === activeId)) {
      activeId = selectFirst ? conversations[0]?.id || null : null;
    }
    renderList();
    renderHeader();
    await subscribeToCallSignals();
    if (activeId) {
      await Promise.all([loadMessages(activeId), subscribeToMessages(activeId)]);
    } else {
      messages = [];
      renderMessages();
      if (messageChannel) {
        await supabase.removeChannel(messageChannel);
        messageChannel = null;
      }
    }
  }

  async function createConversation() {
    const email = window.prompt('Masukkan email akun Aschat teman:');
    if (email === null) return;
    const normalized = email.trim().toLocaleLowerCase('en-US');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      toast('Masukkan alamat email yang valid.');
      return;
    }
    const { data, error } = await supabase.rpc('start_direct_conversation', { other_email: normalized });
    if (error) {
      console.error('Chat baru tidak dapat dibuat.', error);
      toast(error.message.includes('No Aschat account') ? 'Email itu belum terdaftar di Aschat.' : `Chat baru gagal: ${error.message}`);
      return;
    }
    activeId = data;
    appShell.classList.add('chat-open');
    await loadConversations(false);
    await loadStatuses();
    document.querySelector('#message-input').focus();
  }

  async function sendMessage(text) {
    const conversation = activeConversation();
    const body = text.trim();
    if (!conversation || !body) return;
    const { error } = await supabase.from('messages').insert({
      conversation_id: conversation.id, sender_id: user.id, body
    });
    if (error) {
      console.error('Pesan tidak dapat dikirim.', error);
      toast(`Pesan gagal dikirim: ${error.message}`);
      return;
    }
    input.value = '';
    input.style.height = 'auto';
    await loadMessages(conversation.id);
    await loadConversations(false);
  }

  async function insertVoiceNote(blob) {
    const conversation = conversations.find((item) => item.id === recordingConversationId);
    if (!conversation) {
      toast('Percakapan sudah tidak tersedia.');
      return;
    }
    const path = `${conversation.id}/${user.id}/${crypto.randomUUID()}.webm`;
    const { error: uploadError } = await supabase.storage.from('aschat-voice').upload(path, blob, {
      contentType: blob.type || 'audio/webm',
      upsert: false
    });
    if (uploadError) {
      console.error('Voice note tidak dapat diunggah.', uploadError);
      toast(`Voice note gagal diunggah: ${uploadError.message}`);
      return;
    }
    const { error } = await supabase.from('messages').insert({
      conversation_id: conversation.id,
      sender_id: user.id,
      body: '',
      audio_path: path
    });
    if (error) {
      console.error('Voice note tidak dapat dikirim.', error);
      toast(`Voice note gagal dikirim: ${error.message}`);
      return;
    }
    toast(`Voice note terkirim · ${Math.max(1, Math.round((Date.now() - recordingStartedAt) / 1000))} detik`);
    await loadMessages(conversation.id);
  }

  async function startRecording() {
    const conversation = activeConversation();
    if (!conversation) {
      toast('Pilih percakapan sebelum merekam voice note.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast('Browser belum mendukung rekaman. Gunakan localhost atau HTTPS.');
      return;
    }
    try {
      recordingConversationId = conversation.id;
      recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingChunks = [];
      recorder = new MediaRecorder(recordingStream);
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) recordingChunks.push(event.data);
      });
      recorder.addEventListener('stop', () => {
        const blob = new Blob(recordingChunks, { type: recorder.mimeType || 'audio/webm' });
        void insertVoiceNote(blob).finally(() => {
          recordingStream?.getTracks().forEach((track) => track.stop());
          recordingStream = null;
          document.querySelector('#voice-button').classList.remove('recording');
          document.querySelector('#voice-hint').textContent = 'klik ikon mic untuk merekam voice note';
        });
      }, { once: true });
      recordingStartedAt = Date.now();
      recorder.start();
      document.querySelector('#voice-button').classList.add('recording');
      document.querySelector('#voice-hint').textContent = 'sedang merekam · klik mic untuk mengirim';
    } catch (error) {
      console.error('Voice note gagal direkam.', error);
      recordingStream?.getTracks().forEach((track) => track.stop());
      recordingStream = null;
      toast('Mikrofon tidak tersedia. Izinkan akses mikrofon, lalu coba lagi.');
    }
  }

  async function sendCallSignal(event, payload = {}) {
    if (!callState) return;
    const { error } = await supabase.from('call_signals').insert({
      conversation_id: callState.conversationId,
      sender_id: user.id,
      recipient_id: callState.peerId,
      event,
      payload
    });
    if (error) {
      console.error('Sinyal panggilan gagal dikirim.', error);
      toast(`Panggilan gagal: ${error.message}`);
    }
  }

  function renderCallPerson(conversation) {
    const avatar = document.querySelector('#call-avatar');
    renderAvatar(avatar, conversation, 'call-avatar');
    document.querySelector('#call-name').textContent = conversation.name;
  }

  async function createPeerConnection() {
    const connection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    callState.connection = connection;
    callState.pendingCandidates ||= [];
    connection.onicecandidate = (event) => {
      if (event.candidate) void sendCallSignal('candidate', { candidate: event.candidate.toJSON() });
    };
    connection.ontrack = (event) => {
      const stream = event.streams[0];
      document.querySelector('#remote-audio').srcObject = stream;
      const remoteVideo = document.querySelector('#remote-video');
      remoteVideo.srcObject = stream;
      remoteVideo.hidden = callState.type !== 'video';
      document.querySelector('#call-avatar').hidden = callState.type === 'video';
    };
    connection.onconnectionstatechange = () => {
      if (['connected', 'connecting'].includes(connection.connectionState)) {
        document.querySelector('#call-status').textContent = connection.connectionState === 'connected' ? 'Panggilan tersambung' : 'Menghubungkan...';
      }
      if (['failed', 'disconnected'].includes(connection.connectionState)) {
        document.querySelector('#call-status').textContent = 'Koneksi terputus. Coba panggil kembali.';
      }
    };
    callState.localStream.getTracks().forEach((track) => connection.addTrack(track, callState.localStream));
    if (callState.type === 'video') {
      const localVideo = document.querySelector('#local-video');
      localVideo.srcObject = callState.localStream;
      localVideo.hidden = false;
    }
    return connection;
  }

  async function beginCall(type) {
    const conversation = activeConversation();
    if (!conversation || callState) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      toast('Panggilan memerlukan akses mikrofon/kamera dan koneksi HTTPS.');
      return;
    }
    try {
      callState = { conversationId: conversation.id, peerId: conversation.peerId, type, pendingCandidates: [] };
      renderCallPerson(conversation);
      document.querySelector('#call-label').textContent = type === 'video' ? 'PANGGILAN VIDEO' : 'PANGGILAN SUARA';
      document.querySelector('#call-status').textContent = 'Memanggil...';
      document.querySelector('#accept-call').hidden = true;
      document.querySelector('#call-overlay').hidden = false;
      callState.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'video' });
      const connection = await createPeerConnection();
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await sendCallSignal('offer', { description: connection.localDescription, type });
    } catch (error) {
      console.error('Panggilan tidak dapat dimulai.', error);
      toast(`Panggilan gagal dimulai: ${error.message}`);
      await closeCall(false);
    }
  }

  async function handleCallSignal(signal) {
    if (signal.sender_id === user.id) return;
    if (signal.event === 'offer') {
      if (callState) {
        await supabase.from('call_signals').insert({
          conversation_id: signal.conversation_id, sender_id: user.id,
          recipient_id: signal.sender_id, event: 'hangup', payload: {}
        });
        return;
      }
      const conversation = conversations.find((item) => item.id === signal.conversation_id);
      if (!conversation) return;
      callState = {
        conversationId: signal.conversation_id,
        peerId: signal.sender_id,
        type: signal.payload.type === 'video' ? 'video' : 'suara',
        pendingOffer: signal.payload.description,
        pendingCandidates: earlyCallCandidates.get(signal.conversation_id) || []
      };
      earlyCallCandidates.delete(signal.conversation_id);
      renderCallPerson(conversation);
      document.querySelector('#call-label').textContent = 'PANGGILAN MASUK';
      document.querySelector('#call-status').textContent = callState.type === 'video' ? 'Panggilan video masuk' : 'Panggilan suara masuk';
      document.querySelector('#accept-call').hidden = false;
      document.querySelector('#call-overlay').hidden = false;
      activeId = conversation.id;
      appShell.classList.add('chat-open');
      renderList();
      renderHeader();
      await loadMessages(activeId);
      return;
    }
    if (signal.event === 'candidate' && (!callState || callState.conversationId !== signal.conversation_id)) {
      const candidates = earlyCallCandidates.get(signal.conversation_id) || [];
      candidates.push(signal.payload.candidate);
      earlyCallCandidates.set(signal.conversation_id, candidates);
      return;
    }
    if (!callState || callState.conversationId !== signal.conversation_id || callState.peerId !== signal.sender_id) return;
    if (signal.event === 'answer' && callState.connection) {
      await callState.connection.setRemoteDescription(signal.payload.description);
      for (const candidate of callState.pendingCandidates.splice(0)) await callState.connection.addIceCandidate(candidate);
    } else if (signal.event === 'candidate' && signal.payload.candidate) {
      if (callState.connection?.remoteDescription) {
        await callState.connection.addIceCandidate(signal.payload.candidate);
      } else {
        callState.pendingCandidates.push(signal.payload.candidate);
      }
    } else if (signal.event === 'hangup') {
      await closeCall(false);
      toast('Panggilan diakhiri.');
    }
  }

  async function acceptCall() {
    if (!callState?.pendingOffer) return;
    try {
      callState.localStream = await navigator.mediaDevices.getUserMedia({
        audio: true, video: callState.type === 'video'
      });
      const connection = await createPeerConnection();
      await connection.setRemoteDescription(callState.pendingOffer);
      for (const candidate of callState.pendingCandidates.splice(0)) await connection.addIceCandidate(candidate);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      await sendCallSignal('answer', { description: connection.localDescription });
      document.querySelector('#call-label').textContent = callState.type === 'video' ? 'PANGGILAN VIDEO' : 'PANGGILAN SUARA';
      document.querySelector('#call-status').textContent = 'Menghubungkan...';
      document.querySelector('#accept-call').hidden = true;
    } catch (error) {
      console.error('Panggilan tidak dapat diterima.', error);
      toast(`Gagal menerima panggilan: ${error.message}`);
      await closeCall();
    }
  }

  async function closeCall(notifyPeer = true) {
    const currentCall = callState;
    callState = null;
    if (currentCall) earlyCallCandidates.delete(currentCall.conversationId);
    if (notifyPeer && currentCall) {
      const { error } = await supabase.from('call_signals').insert({
        conversation_id: currentCall.conversationId,
        sender_id: user.id,
        recipient_id: currentCall.peerId,
        event: 'hangup',
        payload: {}
      });
      if (error) console.error('Sinyal akhir panggilan gagal dikirim.', error);
    }
    currentCall?.connection?.close();
    currentCall?.localStream?.getTracks().forEach((track) => track.stop());
    document.querySelector('#local-video').srcObject = null;
    document.querySelector('#local-video').hidden = true;
    document.querySelector('#remote-video').srcObject = null;
    document.querySelector('#remote-video').hidden = true;
    document.querySelector('#remote-audio').srcObject = null;
    document.querySelector('#call-avatar').hidden = false;
    document.querySelector('#accept-call').hidden = true;
    document.querySelector('#call-overlay').hidden = true;
  }

  async function startApp(authenticatedUser) {
    user = authenticatedUser;
    if (!user) {
      user = null;
      if (messageChannel) await supabase.removeChannel(messageChannel);
      messageChannel = null;
      if (statusChannel) await supabase.removeChannel(statusChannel);
      statusChannel = null;
      await Promise.all(signalChannels.map((item) => supabase.removeChannel(item.channel)));
      signalChannels = [];
      if (callState) await closeCall(false);
      setAuthView(false);
      conversations = [];
      messages = [];
      statusGroups = [];
      renderStatuses();
      closeStatusComposer();
      closeStatusViewer();
      return;
    }
    setAuthView(true);
    const label = user.user_metadata?.display_name || user.phone || 'Saya';
    const profileButton = document.querySelector('#profile-avatar');
    profileButton.textContent = displayInitials(label).slice(0, 1);
    profileButton.title = label;
    await loadConversations();
    await loadStatuses();
    subscribeToStatuses();
  }

  updateAuthMode();
  emailForm.addEventListener('submit', (event) => { void submitEmailAuth(event); });
  document.querySelector('#toggle-auth-mode').addEventListener('click', () => {
    authMode = authMode === 'signin' ? 'signup' : 'signin';
    updateAuthMode();
  });
  document.querySelector('#signout-button').addEventListener('click', async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('Keluar dari Aschat gagal.', error);
      toast(`Gagal keluar: ${error.message}`);
    }
  });
  document.querySelector('#search-input').addEventListener('input', renderList);
  document.querySelector('[data-action="new-chat"]').addEventListener('click', () => { void createConversation(); });
  statusListEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-status-owner]');
    if (!button) return;
    const group = statusGroups.find((item) => item.userId === button.dataset.statusOwner);
    if (!group?.items.length) openStatusComposer();
    else void openStatusViewer(group.userId);
  });
  document.querySelector('#status-compose-open').addEventListener('click', openStatusComposer);
  document.querySelector('#status-composer-close').addEventListener('click', closeStatusComposer);
  document.querySelector('#status-form').addEventListener('submit', (event) => { void submitStatus(event); });
  document.querySelector('#status-viewer-close').addEventListener('click', closeStatusViewer);
  document.querySelector('#status-previous').addEventListener('click', () => {
    if (currentStatusIndex === 0) return;
    currentStatusIndex -= 1;
    void renderCurrentStatus();
  });
  document.querySelector('#status-next').addEventListener('click', () => {
    if (!currentStatusGroup) return;
    if (currentStatusIndex >= currentStatusGroup.items.length - 1) {
      closeStatusViewer();
      return;
    }
    currentStatusIndex += 1;
    void renderCurrentStatus();
  });
  statusComposer.addEventListener('click', (event) => {
    if (event.target === statusComposer) closeStatusComposer();
  });
  statusViewer.addEventListener('click', (event) => {
    if (event.target === statusViewer) closeStatusViewer();
  });
  document.querySelector('.filter-button').addEventListener('click', () => {
    document.querySelector('#search-input').focus();
    toast('Cari chat berdasarkan nama kontak.');
  });
  listEl.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-conversation]');
    if (!button) return;
    activeId = button.dataset.conversation;
    appShell.classList.add('chat-open');
    renderList();
    renderHeader();
    await Promise.all([loadMessages(activeId), subscribeToMessages(activeId)]);
  });
  document.querySelector('#send-button').addEventListener('click', () => { void sendMessage(input.value); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input.value);
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 100)}px`;
  });
  document.querySelector('#emoji-button').addEventListener('click', () => {
    emojiPicker.innerHTML = emojiList.map((emoji) => `<button type="button" aria-label="Emoji ${emoji}">${emoji}</button>`).join('');
    emojiPicker.hidden = !emojiPicker.hidden;
  });
  emojiPicker.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    input.setRangeText(button.textContent, input.selectionStart, input.selectionEnd, 'end');
    input.focus();
    emojiPicker.hidden = true;
  });
  const stopRecording = () => {
    if (recorder?.state === 'recording') recorder.stop();
  };
  document.querySelector('#voice-button').addEventListener('click', () => {
    if (recorder?.state === 'recording') stopRecording();
    else void startRecording();
  });
  document.querySelector('#voice-hint').addEventListener('click', () => {
    if (recorder?.state === 'recording') stopRecording();
    else void startRecording();
  });
  document.querySelectorAll('[data-call]').forEach((button) => {
    button.addEventListener('click', () => { void beginCall(button.dataset.call === 'video' ? 'video' : 'suara'); });
  });
  document.querySelector('#accept-call').addEventListener('click', () => { void acceptCall(); });
  document.querySelector('#end-call').addEventListener('click', () => { void closeCall(); });
  document.querySelector('#call-close').addEventListener('click', () => { void closeCall(); });
  document.querySelector('#mute-call').addEventListener('click', (event) => {
    const tracks = callState?.localStream?.getAudioTracks() || [];
    const enabled = tracks.some((track) => track.enabled);
    tracks.forEach((track) => { track.enabled = !enabled; });
    event.currentTarget.setAttribute('aria-label', enabled ? 'Aktifkan mikrofon' : 'Bisukan mikrofon');
    event.currentTarget.style.background = enabled ? '#ffffff35' : '';
  });
  document.querySelector('#speaker-call').addEventListener('click', () => {
    const audio = document.querySelector('#remote-audio');
    audio.muted = !audio.muted;
    toast(audio.muted ? 'Speaker dibisukan.' : 'Speaker aktif.');
  });
  document.querySelector('#mobile-back').addEventListener('click', () => appShell.classList.remove('chat-open'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      emojiPicker.hidden = true;
      if (!statusComposer.hidden) closeStatusComposer();
      if (!statusViewer.hidden) closeStatusViewer();
      appShell.classList.remove('chat-open');
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      document.querySelector('#search-input').focus();
    }
  });
  document.querySelectorAll('[data-action="show-calls"], [data-action="show-contacts"], [data-action="show-settings"], [data-action="conversation-info"], [data-action="attachment"]').forEach((button) => {
    button.addEventListener('click', () => toast('Fitur ini akan ditambahkan pada pembaruan berikutnya.'));
  });

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    console.error('Sesi Aschat tidak dapat dipulihkan.', sessionError);
    authMessage(`Sesi gagal dibaca: ${sessionError.message}`, true);
  }
  await startApp(sessionData?.session?.user || null);
  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => { void startApp(session?.user || null); }, 0);
  });
}

void initialize();
