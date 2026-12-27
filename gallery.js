const gallery = document.querySelector('main');
const viewer = document.querySelector('.viewer');
const zoom = viewer.querySelector('.zoom');
const viewerStatus = viewer.querySelector('.viewer-status');
let currentImage = null;
let queuedStep = 0;

// A courtesy prompt for the static gallery. The photo URLs are still public.
function requestAccess() {
  const password = ' '.repeat(4);
  const cookie = 'sw_gallery=v1';
  const prompt = document.querySelector('.access');
  const form = prompt.querySelector('form');
  const input = form.querySelector('input');
  const error = form.querySelector('[role="alert"]');

  try {
    if (document.cookie.split(';').some(item => item.trim() === cookie)) {
      prompt.remove();
      return;
    }
  } catch {
    // Browsers that block cookies can still open the gallery for this visit.
  }

  prompt.addEventListener('cancel', event => event.preventDefault());
  input.addEventListener('input', () => {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (input.value !== password) {
      input.value = '';
      input.setAttribute('aria-invalid', 'true');
      error.textContent = 'Incorrect password. Try again.';
      input.focus();
      return;
    }

    try {
      document.cookie = cookie + '; Max-Age=2592000; Path=/; SameSite=Lax';
    } catch {
      // Remembering access is optional.
    }
    prompt.close();
    prompt.remove();
  });
  prompt.showModal();
}

// Size a landscape like one of three 3:2 prints, stepping down on smaller screens.
function arrangeRows(photos, width) {
  const columns = Math.max(1, Math.min(3, Math.floor(width / 288)));
  const targetHeight = width / (columns * 1.5);
  const order = [];

  // Each row fills the gallery at its own height, preserving the original frames.
  let start = 0;
  while (start < photos.length) {
    let end = start;
    let sum = 0;
    let narrowest = Infinity;
    let height = Infinity;

    while (end < photos.length) {
      const { ratio } = photos[end];
      const candidate = width / (sum + ratio);
      narrowest = Math.min(narrowest, ratio);
      const tooNarrow = candidate * narrowest < 160;
      const worseFit = Math.abs(candidate - targetHeight) > Math.abs(height - targetHeight);
      if (end > start && (columns === 1 || tooNarrow || worseFit)) break;

      height = candidate;
      sum += ratio;
      end++;
      if (height <= targetHeight) break;
    }

    // In a pair, the photographer can choose which image goes on the left.
    const row = photos.slice(start, end);
    if (row.length === 2 && row[1].figure.hasAttribute('data-first-in-pair')) row.reverse();

    const partial = start > 0 && end === photos.length && row.length < columns && height > targetHeight;
    const rowHeight = partial ? targetHeight : height;
    for (const photo of row) {
      const { figure, ratio } = photo;
      figure.style.height = rowHeight + 'px';
      // Let flex distribute the final pixel to avoid rounding onto another line.
      figure.style.flexBasis = (partial ? rowHeight : rowHeight - 1) * ratio + 'px';
      figure.style.flexGrow = partial ? 0 : 10 * ratio;
      const slot = gallery.children[order.length];
      if (slot !== figure) gallery.insertBefore(figure, slot);
      order.push(photo);
    }
    start = end;
  }
  return order;
}

function preparePhoto(figure) {
  const link = figure.querySelector('a');
  const image = link.querySelector('img');
  const ratio = Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
  const source = image.getAttribute('src');

  if (viewer.showModal) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', openPhoto);
  }

  // Reserve the space before moving a new photo out of the inert template.
  if (!figure.isConnected) {
    figure.classList.add('pending');
    image.removeAttribute('src');
    gallery.append(figure);
  }
  return { figure, link, image, ratio, source };
}

async function loadGallery() {
  const remaining = document.querySelector('#more-photos').content;
  const figures = [gallery.querySelector('figure'), ...remaining.querySelectorAll('figure')];
  const photos = figures.map(preparePhoto);
  let loadOrder = photos;
  if (photos.length > 1) {
    gallery.classList.add('series');
    const totalRatio = photos.reduce((sum, photo) => sum + photo.ratio, 0);
    gallery.style.setProperty('--spread-width', totalRatio * 78 + 'svh');
    let width = gallery.getBoundingClientRect().width;
    loadOrder = arrangeRows(photos, width);
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      // Changing the row heights also resizes the observed gallery.
      requestAnimationFrame(() => arrangeRows(photos, width));
    }).observe(gallery);
  }

  for (const { figure, link, image, source } of loadOrder) {
    if (!image.hasAttribute('src')) image.src = source;
    try {
      await image.decode();
    } catch {
      // Reserve the missing photo's space so the rest of the row stays put.
      link.replaceWith(document.createElement('div'));
    }
    figure.classList.remove('pending');
    if (queuedStep) changePhoto(queuedStep);
  }
}

function showPhoto(image) {
  currentImage = image;
  zoom.setAttribute('aria-pressed', 'false');
  zoom.replaceChildren(image.cloneNode());
  viewer.scrollTo(0, 0);
  const caption = image.closest('figure').querySelector('figcaption');
  viewerStatus.textContent = caption.textContent.trim().replace(/\s+/g, ' ');
}

function changePhoto(step) {
  // Only photos still in the gallery can be opened.
  const images = Array.from(gallery.querySelectorAll('img'));
  const index = images.indexOf(currentImage);
  queuedStep = 0;
  if (index < 0 || images.length < 2) return;

  const next = images[(index + step + images.length) % images.length];
  if (next.closest('.pending')) {
    // Wait for the gallery's existing download instead of starting another.
    queuedStep = step;
    return;
  }
  showPhoto(next);
}

function openPhoto(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();

  showPhoto(event.currentTarget.querySelector('img'));
  viewer.showModal();
}

requestAccess();
loadGallery();

if (viewer.showModal) {
  viewer.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    changePhoto(event.key === 'ArrowRight' ? 1 : -1);
  });

  let swipeStart = null;
  viewer.addEventListener('touchstart', event => {
    swipeStart = null;
    if (event.touches.length !== 1 || event.target.closest('.close')) return;
    if (zoom.getAttribute('aria-pressed') === 'true' || window.visualViewport?.scale > 1) return;
    swipeStart = event.touches[0];
  }, { passive: true });

  viewer.addEventListener('touchcancel', () => { swipeStart = null; });
  viewer.addEventListener('touchend', event => {
    if (!swipeStart) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.clientX;
    const dy = touch.clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

    // A swipe must not also trigger the tap to zoom or dismiss the viewer.
    if (event.cancelable) event.preventDefault();
    changePhoto(dx < 0 ? 1 : -1);
  }, { passive: false });

  zoom.addEventListener('click', event => {
    const enlarge = zoom.getAttribute('aria-pressed') === 'false';
    const bounds = zoom.getBoundingClientRect();
    zoom.setAttribute('aria-pressed', String(enlarge));
    if (!enlarge) return;

    // Center the selected detail, or the middle of the frame for keyboard users.
    const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5;
    const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5;
    viewer.scrollTo(
      x * zoom.offsetWidth - viewer.clientWidth / 2,
      y * zoom.offsetHeight - viewer.clientHeight / 2
    );
  });

  viewer.querySelector('.close').addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', event => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener('close', () => {
    currentImage = null;
    queuedStep = 0;
    swipeStart = null;
    viewerStatus.textContent = '';
    zoom.setAttribute('aria-pressed', 'false');
    zoom.replaceChildren();
  });
}
