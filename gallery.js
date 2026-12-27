const gallery = document.querySelector('main');
const viewer = document.querySelector('dialog');
const zoom = viewer.querySelector('.zoom');
const viewerStatus = viewer.querySelector('.viewer-status');
let currentImage = null;
let queuedStep = 0;

// Find row breaks for the entire series, so the last row fits as well as the first.
function arrangeRows(photos, width) {
  const gap = parseFloat(getComputedStyle(gallery).columnGap);
  const targetHeight = Math.min(460, Math.max(280, width * 0.31));
  const rows = [{ cost: 0 }];

  for (let end = 1; end <= photos.length; end++) {
    let sum = 0;
    let narrowest = Infinity;
    let best = { cost: Infinity };

    for (let start = end - 1; start >= 0 && end - start <= 5; start--) {
      sum += photos[start].ratio;
      narrowest = Math.min(narrowest, photos[start].ratio);
      const height = (width - (end - start - 1) * gap) / sum;
      if (end - start > 1 && height * narrowest < 160) break;

      const cost = rows[start].cost + Math.log(height / targetHeight) ** 2;
      if (cost < best.cost) best = { cost, start, height };
    }
    rows.push(best);
  }

  // Leave a pixel of height for flex to distribute proportionally. This keeps
  // subpixel rounding from wrapping the last image onto a new line.
  for (let end = photos.length; end > 0;) {
    const { start, height } = rows[end];
    for (let i = start; i < end; i++) {
      const { figure, ratio } = photos[i];
      figure.style.flexBasis = (height - 1) * ratio + 'px';
    }
    end = start;
  }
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
  figure.style.setProperty('--ratio', ratio);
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
  if (photos.length > 1) {
    gallery.classList.add('series');
    const totalRatio = photos.reduce((sum, photo) => sum + photo.ratio, 0);
    gallery.style.setProperty('--spread-width', totalRatio * 78 + 'svh');
    const layout = () => arrangeRows(photos, gallery.getBoundingClientRect().width);
    layout();
    window.addEventListener('resize', layout);
  }

  for (const { figure, link, image, source } of photos) {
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
