import { createClient } from '@supabase/supabase-js';

async function initialize() {
  const config = import.meta.env;
  const appShell = document.querySelector('.app-shell');
  const authScreen = document.querySelector('#auth-screen');
  const demoBanner = document.querySelector('#demo-banner');

  if (!config.VITE_SUPABASE_URL || !config.VITE_SUPABASE_ANON_KEY) {
    appShell.hidden = false;
    demoBanner.hidden = false;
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
      if (messageChannel) await supabase.removeChannel(messageChannel);
      messageChannel = null;
      await Promise.all(signalChannels.map((item) => supabase.removeChannel(item.channel)));
      signalChannels = [];
      if (callState) await closeCall(false);
      setAuthView(false);
      conversations = [];
      messages = [];
      return;
    }
    setAuthView(true);
    const label = user.user_metadata?.display_name || user.phone || 'Saya';
    const profileButton = document.querySelector('#profile-avatar');
    profileButton.textContent = displayInitials(label).slice(0, 1);
    profileButton.title = label;
    await loadConversations();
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
