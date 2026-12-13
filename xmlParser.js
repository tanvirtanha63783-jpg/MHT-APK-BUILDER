// Turns Android XML into a phone-like preview. Uses textContent everywhere, never raw HTML from user data.
const PLACEHOLDER_IMG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#222"/><text x="10" y="45" fill="#00FF88" font-size="11">ImageView</text></svg>');

const CONTAINER_TAGS = new Set([
  'LinearLayout', 'RelativeLayout', 'FrameLayout', 'ScrollView', 'CardView',
  'ConstraintLayout', 'GridLayout', 'LinearLayoutCompat', 'View',
]);

function attrOf(node, name) {
  return node.getAttribute(`android:${name}`) ?? node.getAttribute(name);
}

function dpToPx(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? `${n}px` : null;
}

function buildPreviewNode(node, resources) {
  if (node.nodeType !== 1) return null;
  const tag = node.tagName.split('.').pop();
  let el;

  switch (tag) {
    case 'TextView':
      el = document.createElement('div');
      el.textContent = attrOf(node, 'text') || 'TextView';
      break;
    case 'Button':
      el = document.createElement('button');
      el.className = 'pv-button';
      el.textContent = attrOf(node, 'text') || 'BUTTON';
      break;
    case 'EditText':
      el = document.createElement('input');
      el.placeholder = attrOf(node, 'hint') || attrOf(node, 'text') || 'Enter text';
      break;
    case 'ImageView': {
      el = document.createElement('img');
      el.className = 'pv-image';
      el.alt = '';
      const src = attrOf(node, 'src') || '';
      const match = src.match(/^@drawable\/(.+)$/);
      const res = match && resources.find((r) => r.type === 'DRAWABLE' && r.resourceName === match[1]);
      el.src = res ? mediaUrl(`/api/resources/${res.id}/stream`) : PLACEHOLDER_IMG;
      el.dataset.imageId = (attrOf(node, 'id') || '').replace(/^@\+?id\//, '');
      el.title = 'Tap to choose an image';
      break;
    }
    case 'CheckBox':
    case 'Switch': {
      el = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'pv-check';
      el.appendChild(box);
      el.appendChild(document.createTextNode(attrOf(node, 'text') || tag));
      break;
    }
    case 'ProgressBar':
      el = document.createElement('progress');
      el.value = 60;
      el.max = 100;
      el.style.width = '100%';
      break;
    default:
      el = document.createElement('div');
  }

  if (CONTAINER_TAGS.has(tag)) {
    el.style.display = 'flex';
    el.style.flexDirection = tag === 'LinearLayout' && attrOf(node, 'orientation') === 'horizontal' ? 'row' : 'column';
    if (tag === 'CardView') {
      el.style.borderRadius = '12px';
      el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.4)';
    }
  }

  const w = attrOf(node, 'layout_width');
  const h = attrOf(node, 'layout_height');
  if (w === 'match_parent') el.style.width = '100%';
  else if (w && dpToPx(w)) el.style.width = dpToPx(w);
  if (h === 'match_parent') el.style.height = '100%';
  else if (h && dpToPx(h)) el.style.height = dpToPx(h);

  const bg = attrOf(node, 'background');
  if (bg && bg.startsWith('#')) el.style.backgroundColor = bg;

  const color = attrOf(node, 'textColor');
  if (color && color.startsWith('#')) el.style.color = color;

  const size = attrOf(node, 'textSize');
  if (size && dpToPx(size)) el.style.fontSize = dpToPx(size);

  const pad = attrOf(node, 'padding');
  if (pad && dpToPx(pad)) el.style.padding = dpToPx(pad);

  for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
    const m = attrOf(node, `layout_margin${side}`);
    if (m && dpToPx(m)) el.style[`margin${side}`] = dpToPx(m);
  }

  const gravity = attrOf(node, 'gravity') || '';
  if (gravity.includes('center')) {
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.textAlign = 'center';
  }

  for (const child of Array.from(node.children)) {
    const childEl = buildPreviewNode(child, resources);
    if (childEl) el.appendChild(childEl);
  }
  return el;
}

function renderAndroidPreview(screen, xmlString, resources = []) {
  screen.textContent = '';
  const doc = new DOMParser().parseFromString(xmlString, 'text/xml');
  if (doc.querySelector('parsererror')) {
    const err = document.createElement('div');
    err.className = 'preview-error';
    err.textContent = 'XML syntax error. Open the XML editor to fix it.';
    screen.appendChild(err);
    return;
  }
  const root = buildPreviewNode(doc.documentElement, resources);
  if (root) screen.appendChild(root);
}

// Sets android:src on the ImageView whose android:id matches viewId. Returns the new XML or null.
function setImageSourceInXml(xmlString, viewId, drawableName) {
  const doc = new DOMParser().parseFromString(xmlString, 'text/xml');
  if (doc.querySelector('parsererror')) return null;

  const target = Array.from(doc.getElementsByTagName('*')).find((el) =>
    el.tagName.split('.').pop() === 'ImageView' &&
    (el.getAttribute('android:id') || '').replace(/^@\+?id\//, '') === viewId
  );
  if (!target) return null;

  target.setAttribute('android:src', `@drawable/${drawableName}`);
  let out = new XMLSerializer().serializeToString(doc);
  if (!out.startsWith('<?xml')) out = '<?xml version="1.0" encoding="utf-8"?>\n' + out;
  return out;
}
