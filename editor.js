// XML and Java code editor (textarea with line numbers, tab support and quick checks).
function findJavaFileForPage(page) {
  return state.project.javaFiles.find((j) => j.linkedXml === page.fileName) || state.project.javaFiles[0];
}

function openEditor(mode) {
  const page = state.page;
  if (!page) return;
  const textarea = document.getElementById('editor-textarea');

  if (mode === 'XML') {
    state.editor.javaFile = null;
    document.getElementById('editor-title').textContent = `XML EDITOR — ${page.fileName}`;
    textarea.value = page.content;
  } else {
    const jf = findJavaFileForPage(page);
    if (!jf) return alert('No Java file is linked to this page.');
    state.editor.javaFile = jf;
    document.getElementById('editor-title').textContent = `JAVA EDITOR — ${jf.className}.java`;
    textarea.value = jf.content;
  }
  state.editor.mode = mode;
  document.getElementById('editor-validation-msg').textContent = '';
  updateLineNumbers();
  document.getElementById('editor-modal').classList.remove('hidden');
}

function closeEditor() {
  document.getElementById('editor-modal').classList.add('hidden');
}

function updateLineNumbers() {
  const textarea = document.getElementById('editor-textarea');
  const count = textarea.value.split('\n').length;
  document.getElementById('editor-lines').textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
}

function formatEditor() {
  const textarea = document.getElementById('editor-textarea');
  textarea.value = textarea.value
    .split('\n')
    .map((line) => line.replace(/\t/g, '    ').replace(/\s+$/, ''))
    .join('\n')
    .trim() + '\n';
  updateLineNumbers();
}

// Quick check in the browser so the user sees problems before the server call.
function quickXmlCheck(content) {
  const doc = new DOMParser().parseFromString(content, 'text/xml');
  const err = doc.querySelector('parsererror');
  return err ? 'XML error: check opening and closing tags, quotes and = signs.' : '';
}

async function saveEditor() {
  const content = document.getElementById('editor-textarea').value;
  const msg = document.getElementById('editor-validation-msg');
  msg.textContent = '';

  try {
    if (state.editor.mode === 'XML') {
      const problem = quickXmlCheck(content);
      if (problem) {
        msg.textContent = problem;
        return;
      }
      await saveXmlPage(content);
    } else {
      const jf = state.editor.javaFile;
      const { javaFile } = await apiRequest(`/api/projects/${state.project.id}/java/${jf.id}`, {
        method: 'PUT',
        body: { content },
      });
      jf.content = javaFile.content;
    }
    closeEditor();
  } catch (err) {
    msg.textContent = err.message;
  }
}

function setupEditor() {
  const textarea = document.getElementById('editor-textarea');
  const gutter = document.getElementById('editor-lines');

  textarea.addEventListener('input', updateLineNumbers);
  textarea.addEventListener('scroll', () => { gutter.scrollTop = textarea.scrollTop; });
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + '    ' + textarea.value.slice(end);
      textarea.selectionStart = textarea.selectionEnd = start + 4;
      updateLineNumbers();
    }
  });
}
