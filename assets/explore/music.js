import { buildDiscography, deyoArchive } from './discography.js';
import { mountTrackDetails } from './jukebox.js';

const soundtrack = [
    { id: 'journey', title: 'Journey', file: 'journey.m4a', day: 0, duration: 215.67 },
    { id: 'perfectly-happy', title: 'Perfectly Happy', file: 'perfectly-happy.m4a', day: 1, duration: 180.70 },
    { id: '808-daddy-king', title: '808 Daddy King', version: 'DJ Princess Pri Remix', file: '808-daddy-king.mp3', day: 2, duration: 90.72,
        credits: [{ role: 'Remix', names: 'DJ Princess Pri' }] },
    { id: 'command-bounce', title: 'Command Bounce 1.6', version: 'Not Mixed', file: 'command-bounce.m4a', day: 3, duration: 46.14 },
    { id: 'what-u-on', title: 'What U On', version: 'Bounce 7_PN 1', file: 'what-u-on.mp3', day: 4, duration: 85.52 },
    { id: 'forget-u', title: 'Forget U!!!', version: 'Track', file: 'forget-u.mp3', day: 5, duration: 207.70 },
    { id: 'we-did-it', title: 'We FxIN Did It! 2', artist: 'mrDEYO', version: 'Limited', file: 'we-did-it.mp3', day: 6, duration: 139.73 },
    { id: 'dreamer', title: 'Dreamer', file: 'dreamer.mp3', day: 7, duration: 255.72 },
    { id: 'modern-md-bounce', title: 'Modern mD bnc1', artist: 'mD Logic', file: 'modern-md-bounce.mp3', day: 8, duration: 178.68 },
    {
        id: 'jenny-natasha-demo', title: 'Jenny from the Block', version: 'Original demo',
        artist: 'Natasha Ramos', cover: deyoArchive, file: 'jenny-from-the-block-natasha-demo.mp3', duration: 202.75,
        credits: [{ role: 'Writer(s)', names: 'Andre Deyo, Troy Oliver' }, { role: 'Mixing', names: 'Guillermo Edghill Jr. (demo)' }],
    },
];

const roomArt = [
    'Old Bedroom', 'Personal Care Room', 'Game Room', 'Business Room', 'Studio',
    'Distribution Office', 'Collection & Marketing', 'Trophy Room', 'Future & Legacy',
].map((label, day) => ({ label, src: `assets/explore/music-art/room-${day}.webp` }));

const houseArt = { label: 'NFG House', src: 'assets/explore/posters/house.webp' };
const artworkPresets = [
    houseArt,
    ...roomArt,
    { label: 'Andre Deyo #DEYOLYRICS archive', src: deyoArchive },
    { label: 'Notes', src: 'characters/notes.png' },
    { label: 'Notas', src: 'characters/notas.png' },
    { label: 'Mentor', src: 'characters/mentor.png' },
    { label: 'AI', src: 'characters/ai.png' },
    { label: 'Broadway Acura MDX', src: 'assets/explore/posters/broadway-acura-mdx.webp' },
];
const jukeboxVideoByDay = {
    0: 'black.mp4',
    1: 'red.mp4',
    2: 'orange.mp4',
    3: 'yellow.mp4',
    4: 'geen.mp4',
    5: 'blue.mp4',
    6: 'purple.mp4',
    7: 'pink.mp4',
    8: 'white.mp4',
};

const formatter = new Intl.NumberFormat();
const sessionCounts = new Map();
const replayState = new Map();
let databasePromise;
const PREVIEW_SECONDS = 30;

function getReplayState(id) {
    if (replayState.has(id)) return replayState.get(id);
    let saved = { unlocked: false };
    try { saved = { ...saved, ...JSON.parse(localStorage.getItem(`nfg-jukebox-replay:${id}`) || '{}') }; } catch {}
    replayState.set(id, saved);
    return saved;
}

function saveReplayState(id, state) {
    replayState.set(id, state);
    try { localStorage.setItem(`nfg-jukebox-replay:${id}`, JSON.stringify(state)); } catch {}
}


function openStreamStore() {
    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open('nfg-soundtrack-library', 1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore('streams', { keyPath: 'id' });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    return databasePromise;
}

async function readCounts() {
    const db = await openStreamStore();
    return new Promise((resolve, reject) => {
        const request = db.transaction('streams').objectStore('streams').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function countStream(id) {
    const db = await openStreamStore();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('streams', 'readwrite');
        let count;
        transaction.oncomplete = () => resolve(count);
        transaction.onabort = () => reject(transaction.error);
        const store = transaction.objectStore('streams');
        const read = store.get(id);
        read.onsuccess = () => {
            count = (read.result?.count || 0) + 1;
            store.put({ id, count });
        };
    });
}

function observePlayback(audio, onStream, signal) {
    let counted = false;
    let segment;
    const heardFor = 30;

    function startSegment() {
        if (segment || counted || audio.paused || audio.seeking || audio.muted || !audio.volume) return;
        const start = audio.currentTime;
        segment = { start, position: start, advanced: 0, heard: 0, updatedAt: performance.now(), rate: audio.playbackRate };
    }

    function samplePlayback(ended = false) {
        if (!segment || counted) return;
        const now = performance.now();
        const elapsed = (now - segment.updatedAt) / 1000;
        const advance = audio.currentTime - segment.position;
        if (advance < -.02 || advance > elapsed * segment.rate + .5) {
            segment = undefined;
            if (!ended) startSegment();
            return;
        }
        // Buffering and playback-rate changes must not add time that was never heard.
        const played = Math.max(advance, 0);
        segment.advanced += played;
        segment.heard += played / segment.rate;
        segment.position = audio.currentTime;
        segment.updatedAt = now;
        const shortTrack = ended && audio.duration > 0 && audio.duration < heardFor
            && segment.start <= .25 && segment.advanced >= audio.duration - .35;
        if (segment.heard >= heardFor || shortTrack) {
            counted = true;
            onStream();
        }
    }

    function breakSegment() {
        segment = undefined;
    }

    function finishSegment() {
        samplePlayback();
        breakSegment();
    }

    audio.addEventListener('playing', startSegment, { signal });
    audio.addEventListener('timeupdate', () => samplePlayback(), { signal });
    audio.addEventListener('seeking', breakSegment, { signal });
    audio.addEventListener('seeked', () => {
        if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) startSegment();
    }, { signal });
    audio.addEventListener('waiting', finishSegment, { signal });
    audio.addEventListener('pause', () => {
        if (!audio.ended) finishSegment();
    }, { signal });
    audio.addEventListener('ratechange', () => {
        finishSegment();
        startSegment();
    }, { signal });
    audio.addEventListener('volumechange', () => {
        if (audio.muted || !audio.volume) finishSegment();
        else startSegment();
    }, { signal });
    audio.addEventListener('ended', () => {
        samplePlayback(true);
        breakSegment();
        counted = false;
    }, { signal });
}

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function action(className, label) {
    const button = node('button', className, label);
    button.type = 'button';
    return button;
}

function visibleTime(duration) {
    const whole = Math.floor(duration);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function trackMeta(track) {
    const day = track.day === undefined ? '' : `Day ${track.day}`;
    return [day, track.artist, track.version].filter(Boolean).join(' · ');
}

function showPlayButton(button, track, playing) {
    button.textContent = playing ? 'Pause' : 'Play';
    button.setAttribute('aria-label', `${button.textContent} ${track.title}`);
}

export function mountMusic(container) {
    const root = node('div', 'nfg-music');
    const brand = node('header', 'nfg-music-brand');
    const brandLogo = node('img', 'nfg-music-brand-logo');
    brandLogo.src = new URL('../../logo.png.webp', import.meta.url).href;
    brandLogo.alt = 'Notes For Goats';
    const brandCopy = node('div', 'nfg-music-brand-copy');
    brandCopy.append(node('p', 'nfg-music-eyebrow', 'NOTES FOR GOATS PRESENTS'),
        node('h2', '', 'THE JUKEBOX'),
        node('p', '', 'Press play. Find your sound. Keep the journey moving.'));
    brand.append(brandLogo, brandCopy);
    const player = node('section', 'nfg-listening');
    const playerArt = node('div', 'nfg-listening-art');
    const selectedVideo = node('video', 'nfg-listening-video');
    selectedVideo.muted = true;
    selectedVideo.loop = true;
    selectedVideo.playsInline = true;
    selectedVideo.preload = 'metadata';
    selectedVideo.setAttribute('aria-hidden', 'true');
    playerArt.append(selectedVideo);
    const playerBody = node('div', 'nfg-listening-body');
    const selectedTitle = node('h3', 'nfg-listening-title');
    const selectedMeta = node('p', 'nfg-listening-meta');
    const selectedCount = node('p', 'nfg-listening-count');
    selectedCount.setAttribute('aria-live', 'polite');
    const threshold = node('p', 'nfg-listening-rule', '30-SECOND PREVIEW · Unlock each full song for $1.00.');
    const audioSlot = node('div', 'nfg-listening-player');
    const message = node('p', 'nfg-music-feedback');
    message.setAttribute('role', 'status');
    playerBody.append(node('p', 'nfg-listening-label', 'NFG Jukebox'), selectedTitle, selectedMeta,
        audioSlot, selectedCount, threshold, message);
    const detail = mountTrackDetails();
    player.append(playerArt, playerBody, detail.element);

    const catalog = node('section', 'nfg-catalog');
    const heading = node('div', 'nfg-catalog-head');
    const caption = node('div');
    caption.append(node('h3', '', 'Track library'), node('p', '', 'Streams on this browser'));
    const tracks = node('ul', 'nfg-track-list');
    heading.append(caption);
    catalog.append(heading, tracks);
    const discography = buildDiscography(artworkPresets);
    root.append(brand, player, catalog, discography.element);
    container.replaceChildren(root);

    const cards = new Map();
    const counts = new Map(sessionCounts);
    let pendingPurchaseTrack = null;
    let purchaseOverlay = null;
    let purchaseDismissController = null;
    const subscriptions = new AbortController();
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('nfg-soundtrack-streams') : null;
    let current;
    let audio;
    let audioEvents;

    function replayNotice(track) {
        const state = getReplayState(track.id);
        return state.unlocked
            ? 'PURCHASED — Full song unlocked. Enjoy unlimited listening.'
            : '30-SECOND PREVIEW — Unlock this song for $1.00 to hear the full track.';
    }

    function canStartPlayback(track) {
        const state = getReplayState(track.id);
        if (state.unlocked) return true;
        if (audio && audio.currentTime >= PREVIEW_SECONDS) {
            message.textContent = '30-SECOND PREVIEW ENDED — To keep listening, select UNLOCK · $1.00. You can close this message and choose another song anytime.';
            return false;
        }
        return true;
    }

    function closePurchase() {
        if (!purchaseOverlay) return;
        const closingOverlay = purchaseOverlay;
        purchaseOverlay = null;
        pendingPurchaseTrack = null;
        purchaseDismissController?.abort();
        purchaseDismissController = null;
        closingOverlay.remove();
        message.textContent = 'Purchase window closed. You can continue with the 30-second preview or unlock the song later.';
    }

    function openPurchase(track) {
        if (purchaseOverlay) { pendingPurchaseTrack = track; return; }
        pendingPurchaseTrack = track;
        const overlay = node('div', 'nfg-jukebox-checkout-backdrop');
        overlay.setAttribute('role', 'presentation');
        const panel = node('section', 'nfg-jukebox-checkout');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'nfg-jukebox-checkout-title');
        const top = node('div', 'nfg-jukebox-checkout-top');
        const eyebrow = node('p', 'nfg-jukebox-checkout-eyebrow', 'NFG JUKEBOX · SECURE ORDER PREVIEW');
        const close = action('nfg-jukebox-checkout-close', '×');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close purchase panel');
        close.setAttribute('title', 'Close and continue listening to the preview');
        close.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            closePurchase();
        });
        top.append(eyebrow, close);
        const title = node('h3', '', 'Unlock the full song');
        title.id = 'nfg-jukebox-checkout-title';
        const intro = node('p', 'nfg-jukebox-checkout-intro', 'Unlock full access to this song for unlimited listening. You can purchase now or listen to the 30-second preview first.');
        const item = node('div', 'nfg-jukebox-checkout-item');
        const itemCopy = node('div');
        itemCopy.append(node('strong', '', track.title), node('span', '', 'Full song access · Unlimited listens'));
        item.append(itemCopy, node('strong', 'nfg-jukebox-checkout-price', '$1.00'));
        const form = node('form', 'nfg-jukebox-checkout-form');
        const nameLabel = node('label', '', 'Contact name');
        const nameInput = node('input'); nameInput.name = 'name'; nameInput.autocomplete = 'name'; nameInput.placeholder = 'Your name';
        nameLabel.append(nameInput);
        const emailLabel = node('label', '', 'Email');
        const emailInput = node('input'); emailInput.name = 'email'; emailInput.type = 'email'; emailInput.autocomplete = 'email'; emailInput.placeholder = 'you@example.com';
        emailLabel.append(emailInput);
        const fields = node('div', 'nfg-jukebox-checkout-fields'); fields.append(nameLabel, emailLabel);
        const note = node('p', 'nfg-jukebox-demo-note', 'DEMO MODE — No payment will be taken. Do not enter card details.');
        const total = node('div', 'nfg-jukebox-checkout-total');
        total.append(node('span', '', 'Total'), node('strong', '', '$1.00 USD'));
        const confirm = action('nfg-jukebox-checkout-confirm', 'Unlock full song · $1.00');
        const cancel = action('nfg-jukebox-checkout-cancel', 'Cancel');
        cancel.addEventListener('click', closePurchase);
        form.append(fields, note, total, confirm, cancel);
        form.addEventListener('submit', event => {
            event.preventDefault();
            if (!nameInput.value.trim() || !emailInput.validity.valid || !emailInput.value.trim()) {
                message.textContent = 'Please enter your name and a valid email address to continue.';
                (!nameInput.value.trim() ? nameInput : emailInput).focus();
                return;
            }
            const chosen = pendingPurchaseTrack;
            const state = getReplayState(chosen.id);
            saveReplayState(chosen.id, { ...state, unlocked: true });
            const chosenCard = cards.get(chosen.id);
            if (chosenCard) { chosenCard.replay.textContent = 'Unlocked'; chosenCard.replay.disabled = true; chosenCard.replay.hidden = false; }
            closePurchase();
            message.textContent = 'DEMO ORDER CONFIRMED — No payment was made. The full song is now unlocked.';
            if (current?.id === chosen.id && audio) {
                if (audio.currentTime >= PREVIEW_SECONDS) audio.currentTime = PREVIEW_SECONDS;
                if (audio.paused) playAudio(audio);
            }
        });
        panel.append(top, title, intro, item, form);
        overlay.append(panel);
        purchaseDismissController = new AbortController();
        const dismissOptions = { signal: purchaseDismissController.signal };
        overlay.addEventListener('click', event => {
            if (event.target === overlay) closePurchase();
        }, dismissOptions);
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && purchaseOverlay === overlay) {
                event.preventDefault();
                closePurchase();
            }
        }, dismissOptions);
        root.append(overlay);
        purchaseOverlay = overlay;
        requestAnimationFrame(() => nameInput.focus());
    }

    function refreshCount(id, count) {
        const label = `${formatter.format(count)} ${count === 1 ? 'stream' : 'streams'}`;
        const card = cards.get(id);
        if (card) card.count.textContent = label;
        if (current?.id === id) selectedCount.textContent = `${label} on this browser`;
    }

    function receiveCount(id, count) {
        counts.set(id, Math.max(counts.get(id) || 0, count));
        refreshCount(id, counts.get(id));
    }

    channel?.addEventListener('message', ({ data }) => {
        if (data && typeof data.id === 'string' && Number.isSafeInteger(data.count)) receiveCount(data.id, data.count);
    }, { signal: subscriptions.signal });

    async function addStream(id) {
        try {
            const count = await countStream(id);
            if (subscriptions.signal.aborted) return;
            receiveCount(id, count);
            channel?.postMessage({ id, count });
        } catch {
            const count = (counts.get(id) || 0) + 1;
            sessionCounts.set(id, count);
            if (subscriptions.signal.aborted) return;
            receiveCount(id, count);
            if (current?.id === id) message.textContent = 'Stream counted for this visit. Browser storage is unavailable.';
        }
    }

    function releaseAudio() {
        audioEvents?.abort();
        if (!audio) return;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        audio = undefined;
    }

    function playAudio(audioElement) {
        audioElement.play().catch(error => {
            if (audio === audioElement && error.name !== 'AbortError') message.textContent = 'This recording could not be played.';
        });
    }

    function selectTrack(track, shouldPlay = false) {
        if (current?.id === track.id) {
            if (shouldPlay) {
                if (audio.paused) { if (canStartPlayback(track)) playAudio(audio); }
                else audio.pause();
            }
            return;
        }
        const oldCard = current && cards.get(current.id);
        if (oldCard) {
            oldCard.row.removeAttribute('data-active');
            showPlayButton(oldCard.play, current, false);
        }
        releaseAudio();
        current = track;
        const card = cards.get(track.id);
        card.row.dataset.active = '';
        selectedTitle.textContent = track.title;
        selectedMeta.textContent = trackMeta(track);
        refreshCount(track.id, counts.get(track.id) || 0);
        message.textContent = replayNotice(track);
        const trackCard = cards.get(track.id);
        if (trackCard?.replay) {
            trackCard.replay.hidden = false;
            trackCard.replay.textContent = getReplayState(track.id).unlocked ? 'Unlocked' : 'Unlock · $1';
            trackCard.replay.disabled = !!getReplayState(track.id).unlocked;
        }
        selectedVideo.pause();
        selectedVideo.removeAttribute('src');
        selectedVideo.load();
        delete selectedVideo.dataset.greenFallback;
        const videoFile = jukeboxVideoByDay[track.day];
        if (videoFile) {
            selectedVideo.src = new URL(`../../Jukebox/${videoFile}`, import.meta.url).href;
            selectedVideo.load();
        }

        audio = node('audio');
        audio.controls = true;
        audio.preload = 'metadata';
        audio.setAttribute('aria-label', `Audio player for ${track.title}`);
        audioEvents = new AbortController();
        const signal = audioEvents.signal;
        audio.addEventListener('play', () => {
            if (!canStartPlayback(track)) { audio.pause(); return; }
            showPlayButton(card.play, track, true);
            message.textContent = getReplayState(track.id).unlocked ? 'Full song unlocked.' : '30-second preview playing. Unlock for $1.00 to hear the full song.';
            if (selectedVideo.getAttribute('src')) selectedVideo.play().catch(() => {});
        }, { signal });
        audio.addEventListener('timeupdate', () => {
            if (!getReplayState(track.id).unlocked && audio.currentTime >= PREVIEW_SECONDS) {
                audio.currentTime = PREVIEW_SECONDS;
                audio.pause();
                message.textContent = '30-SECOND PREVIEW ENDED — To hear the rest of this song, select UNLOCK · $1.00. No purchase is required to browse other songs.';
                showPlayButton(card.play, track, false);
            }
        }, { signal });
        audio.addEventListener('seeking', () => {
            if (!getReplayState(track.id).unlocked && audio.currentTime > PREVIEW_SECONDS) {
                audio.currentTime = PREVIEW_SECONDS;
            }
        }, { signal });
        audio.addEventListener('pause', () => {
            showPlayButton(card.play, track, false);
            selectedVideo.pause();
        }, { signal });
        audio.addEventListener('ended', () => {
            showPlayButton(card.play, track, false);
            selectedVideo.pause();
            if (!getReplayState(track.id).unlocked) {
                message.textContent = '30-SECOND PREVIEW ENDED — Select UNLOCK · $1.00 if you want to hear the full song. You can also choose another track.';
            }
        }, { signal });
        audio.addEventListener('error', () => {
            showPlayButton(card.play, track, false);
            message.textContent = 'This recording could not be loaded.';
        }, { signal });
        selectedVideo.addEventListener('error', () => {
            if (videoFile === 'geen.mp4' && !selectedVideo.dataset.greenFallback) {
                selectedVideo.dataset.greenFallback = 'tried';
                selectedVideo.src = new URL('../../Jukebox/green.mp4', import.meta.url).href;
                selectedVideo.load();
                if (!audio.paused) selectedVideo.play().catch(() => {});
            }
        }, { once: true, signal });
        audio.addEventListener('loadedmetadata', () => {
            if (Number.isFinite(audio.duration)) card.duration.textContent = visibleTime(audio.duration);
        }, { signal });
        observePlayback(audio, () => addStream(track.id), signal);
        audio.src = `assets/explore/audio/${track.file}`;
        audioSlot.replaceChildren(audio);
        detail.show(track, audio, signal);
        if (shouldPlay) playAudio(audio);
    }

    function appendTrack(track) {
        const row = node('li', 'nfg-track');
        const details = node('div', 'nfg-track-details');
        const meta = node('p', 'nfg-track-meta', trackMeta(track));
        const count = node('p', 'nfg-track-count');
        const duration = node('span', 'nfg-track-duration', visibleTime(track.duration));
        const stats = node('div', 'nfg-track-stats');
        stats.append(count, duration);
        details.append(node('h4', '', track.title), meta, stats);
        const controls = node('div', 'nfg-track-actions');
        const play = action('nfg-music-button nfg-track-play', 'Play');
        showPlayButton(play, track, false);
        const replay = action('nfg-music-button nfg-track-replay', 'Unlock · $1');
        replay.title = 'Unlock the full song for $1.00';
        replay.addEventListener('click', () => openPurchase(track));
        controls.append(play, replay);
        play.addEventListener('click', () => selectTrack(track, true));
        row.append(details, controls);
        tracks.append(row);
        cards.set(track.id, { row, count, duration, play, replay });
        refreshCount(track.id, counts.get(track.id) || 0);
        replay.hidden = false;
        if (getReplayState(track.id).unlocked) { replay.textContent = 'Unlocked'; replay.disabled = true; }
    }

    soundtrack.forEach(appendTrack);
    selectTrack(soundtrack[0]);

    readCounts().then(items => {
        if (!subscriptions.signal.aborted) items.forEach(({ id, count }) => receiveCount(id, count));
    }).catch(() => {});

    return {
        destroy() {
            subscriptions.abort();
            channel?.close();
            releaseAudio();
            selectedVideo.pause();
            selectedVideo.removeAttribute('src');
            selectedVideo.load();
            closePurchase();
            discography.destroy();
            root.remove();
        },
    };
}
