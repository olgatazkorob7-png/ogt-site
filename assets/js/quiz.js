/** Lead form: progressive enhancement, no storage of personal data in the browser. */
export function isValidContact(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 254 || /[<>;"']/.test(text)) return false;
  if (!/\s/.test(text)) {
    if (/^[^\s@<>;"']+@[^\s@<>;"']+\.[^\s@<>;"']{2,}$/.test(text)
      || /^@[a-z0-9_]{3,32}$/i.test(text)
      || /^(?:https?:\/\/)?t\.me\/[a-z0-9_]{3,32}\/?$/i.test(text)) {
      return true;
    }
  }
  const phoneCompact = text.replace(/[\s().-]/g, '');
  return /^\+?\d{10,15}$/.test(phoneCompact);
}
export function hasExcessiveLinks(value, maxLinks = 3) {
  const matches = String(value ?? '').match(/https?:\/\/|www\./gi);
  return (matches ? matches.length : 0) > maxLinks;
}
export class LeadSubmissionError extends Error {
  constructor(code) {
    super(code);
    this.name = 'LeadSubmissionError';
    this.code = code;
  }
}
/** Only an explicit JSON acknowledgement is treated as success, never a 200 HTML page. */
export async function sendLead(action, data, { fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(action, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: data,
      signal: controller.signal,
    });
    if (!response.ok) throw new LeadSubmissionError(response.status === 429 ? 'rate-limit' : 'rejected');
    const result = await response.json().catch(() => null);
    // Formspree's SDK recognizes { next: string }; some responses also expose { ok: true }.
    // Render our own confirmation rather than following a URL from the response.
    const acknowledged = result && typeof result === 'object' && !Array.isArray(result)
      && result.ok !== false && !result.error && !result.errors
      && (result.ok === true || (typeof result.next === 'string' && result.next.trim().length > 0));
    if (!acknowledged) throw new LeadSubmissionError('unconfirmed');
  } catch (error) {
    if (error instanceof LeadSubmissionError) throw error;
    throw new LeadSubmissionError(controller.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timeout);
  }
}
export function initQuiz(root = document) {
  const form = root.getElementById('project-quiz');
  if (!form || typeof globalThis.fetch !== 'function' || typeof AbortController !== 'function') return;
  const quiz = form.closest('.lead-quiz') || form;
  const submit = root.getElementById('quiz-submit');
  const submitLabel = root.getElementById('quiz-submit-label');
  const errorBox = root.getElementById('quiz-submit-error');
  const success = root.getElementById('quiz-success');
  const prefillBanner = root.getElementById('quiz-prefill-banner');
  const qualify = root.getElementById('quiz-qualify');
  const channelField = form.querySelector('[name="channel"]');
  const taskField = form.querySelector('[name="task"]');
  const contact = form.elements.namedItem('contact');
  const nameField = form.elements.namedItem('name');
  const message = form.elements.namedItem('message');
  const privacy = form.elements.namedItem('privacy');
  const gotcha = form.elements.namedItem('_gotcha');
  const loadedAt = Date.now();
  let submitting = false;
  let completed = false;
  let started = false;
  let lastAutoNote = '';
  let lastAutoChannel = '';
  function goal(name) {
    try { globalThis.trackGoal?.(name); } catch { /* Analytics must never block a lead. */ }
  }
  function markStarted() {
    if (!started) { started = true; goal('quiz_start'); }
  }
  function showFieldError(name, text) {
    const node = root.getElementById(`quiz-${name}-error`);
    if (!node) return;
    node.textContent = text;
    node.hidden = !text;
    form.querySelectorAll(`[name="${name}"]`).forEach(input => {
      if (text) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
  }
  /** Only two things are required: a valid contact and consent. Name and qualification are optional. */
  function validate() {
    let firstInvalid = null;
    const fail = (name, text) => {
      showFieldError(name, text);
      firstInvalid ||= form.querySelector(`[name="${name}"]`);
    };
    if (nameField.value.length > 80) fail('name', 'Сократите имя до 80 символов.');
    else showFieldError('name', '');
    if (!isValidContact(contact.value)) fail('contact', 'Укажите email, @username, ссылку t.me/username или номер телефона.');
    else showFieldError('contact', '');
    if (message.value.length > 1500) fail('message', 'Сократите описание до 1500 символов.');
    else if (hasExcessiveLinks(message.value)) fail('message', 'Укажите описание задачи своими словами без массовых ссылок.');
    else showFieldError('message', '');
    if (!privacy.checked) fail('privacy', 'Для отправки нужно согласие на обработку данных заявки.');
    else showFieldError('privacy', '');
    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }
  function setBusy(value) {
    submitting = value;
    quiz.setAttribute('aria-busy', String(value));
    form.querySelectorAll('fieldset').forEach(field => { field.disabled = value; });
    if (submit) submit.disabled = value;
    submitLabel.textContent = value ? 'Отправляем…' : 'Отправить';
  }
  function selectRadio(field, value) {
    if (!field || !value) return null;
    const match = [...form.querySelectorAll(`input[name="${field.name}"]`)].find(input => input.value === value);
    if (!match) return null;
    match.checked = true;
    showFieldError(field.name, '');
    return match;
  }
  /** Buttons across the page preset the optional questions — the visitor only needs to add a contact. */
  function applyPrefill({ channel = '', task = '', note = '' }) {
    if (submitting) return;
    if (completed) {
      completed = false;
      form.hidden = false;
      success.hidden = true;
    }
    if (quiz.dataset && quiz.dataset.reveal && quiz.dataset.reveal !== 'done') {
      quiz.dataset.reveal = 'done';
    }
    if (!channel && lastAutoChannel) {
      const prevAuto = [...form.querySelectorAll('input[name="channel"]')].find(input => input.checked && input.value === lastAutoChannel);
      if (prevAuto) prevAuto.checked = false;
      lastAutoChannel = '';
    }
    if (selectRadio(channelField, channel)) lastAutoChannel = channel;
    selectRadio(taskField, task);
    if (message && (message.value.trim() === '' || message.value === lastAutoNote)) {
      message.value = note;
      lastAutoNote = note;
      showFieldError('message', '');
    }
    if (qualify && (channel || task || note)) qualify.open = true;
    if (prefillBanner) {
      const checkedTask = form.querySelector('input[name="task"]:checked');
      const checkedChannel = form.querySelector('input[name="channel"]:checked');
      const taskLabel = checkedTask?.closest?.('.quiz-option')?.querySelector('strong')?.textContent;
      const channelLabel = checkedChannel?.closest?.('.quiz-option')?.querySelector('strong')?.textContent;
      const picked = [taskLabel && `задача: «${taskLabel}»`, channelLabel && `площадка: ${channelLabel}`].filter(Boolean);
      prefillBanner.textContent = picked.length
        ? `Уже выбрано — ${picked.join(', ')}. Осталось указать контакт и нажать «Отправить».`
        : '';
      prefillBanner.hidden = picked.length === 0;
    }
  }
  root.querySelectorAll('[data-quiz-task], [data-quiz-channel]').forEach(trigger => {
    trigger.addEventListener('click', event => {
      event.preventDefault();
      applyPrefill({
        channel: trigger.dataset.quizChannel || '',
        task: trigger.dataset.quizTask || '',
        note: trigger.dataset.quizNote || '',
      });
      const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      quiz.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    });
  });
  form.addEventListener('input', event => {
    const name = event.target.name;
    if (['name', 'contact', 'message', 'privacy'].includes(name)) showFieldError(name, '');
    if (name === 'message' && event.target.value !== lastAutoNote) lastAutoNote = '';
  });
  form.addEventListener('change', event => {
    if (event.target.matches('input[type="radio"]')) {
      markStarted();
      if (event.target.name === 'channel') lastAutoChannel = '';
      if (prefillBanner) prefillBanner.hidden = true;
    }
    if (event.target.name === 'privacy') showFieldError('privacy', '');
  });
  contact.addEventListener('focus', markStarted, { once: true });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || completed) return;
    if (gotcha && String(gotcha.value || '').trim() !== '') return;
    if (Date.now() - loadedAt < 1500) {
      errorBox.textContent = 'Пожалуйста, подождите пару секунд и нажмите «Отправить» снова.';
      errorBox.hidden = false;
      errorBox.focus();
      return;
    }
    if (!validate()) return;
    contact.value = contact.value.trim();
    if (nameField) nameField.value = nameField.value.trim();
    const data = new FormData(form);
    errorBox.hidden = true;
    setBusy(true);
    goal('form_attempt');
    try {
      await sendLead(form.action, data);
      completed = true;
      form.hidden = true;
      success.hidden = false;
      success.focus({ preventScroll: true });
      success.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      goal('form_success');
      goal('form_submit'); // Existing goal is now recorded only after confirmed acceptance.
    } catch (error) {
      const messages = {
        'rate-limit': 'Сервис просит подождать перед повторной отправкой. Данные остались в форме. Можно написать напрямую в Telegram.',
        rejected: 'Сервис вернул ошибку, подтверждения приёма нет. Данные остались в форме. Попробуйте позже или напишите напрямую в Telegram.',
        unconfirmed: 'Не удалось подтвердить приём заявки. Данные остались в форме. Напишите в Telegram или повторите отправку; повтор может создать дубликат.',
        timeout: 'Подтверждение не пришло вовремя. Данные остались в форме. Перед повтором учтите: предыдущая заявка могла уже дойти.',
        network: 'Не удалось подтвердить отправку. Проверьте соединение или напишите в Telegram. Данные остались в форме; повтор может создать дубликат.',
      };
      errorBox.textContent = messages[error.code] || messages.network;
      errorBox.hidden = false;
      errorBox.focus();
    } finally {
      setBusy(false);
    }
  });
  form.noValidate = true;
  quiz.dataset.enhanced = 'true';
}

/**
 * Короткая форма в блоке «Стоимость». Отдельная от основной заявки:
 * те же правила валидации и тот же сервис, но без вопросов квалификации.
 */
export function initQuickForm(root = document) {
  const form = root.getElementById('quick-request-form');
  if (!form || typeof globalThis.fetch !== 'function') return;
  const submit = root.getElementById('quick-submit');
  const label = root.getElementById('quick-submit-label');
  const success = root.getElementById('quick-success');
  const submitError = root.getElementById('quick-submit-error');
  const contact = form.elements.namedItem('contact');
  const nameField = form.elements.namedItem('name');
  const privacy = form.elements.namedItem('privacy');
  const gotcha = form.elements.namedItem('_gotcha');
  const loadedAt = Date.now();
  let busy = false;

  const showError = (field, text) => {
    const node = root.getElementById(`quick-${field}-error`);
    if (!node) return;
    node.textContent = text;
    node.hidden = !text;
    const input = form.querySelector(`[name="${field}"]`);
    if (input) {
      if (text) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  };

  form.addEventListener('input', event => {
    if (['name', 'contact', 'privacy'].includes(event.target.name)) showError(event.target.name, '');
  });
  form.addEventListener('change', event => {
    if (event.target.name === 'privacy') showError('privacy', '');
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    if (gotcha && String(gotcha.value || '').trim() !== '') return;
    if (Date.now() - loadedAt < 1500) {
      submitError.textContent = 'Подождите пару секунд и нажмите «Отправить» снова.';
      submitError.hidden = false;
      submitError.focus();
      return;
    }
    let firstInvalid = null;
    if (!isValidContact(contact.value)) {
      showError('contact', 'Укажите email, @username, ссылку t.me/username или номер телефона.');
      firstInvalid ||= contact;
    } else showError('contact', '');
    if (!privacy.checked) {
      showError('privacy', 'Для отправки нужно согласие на обработку данных.');
      firstInvalid ||= privacy;
    } else showError('privacy', '');
    if (firstInvalid) { firstInvalid.focus(); return; }

    contact.value = contact.value.trim();
    if (nameField) nameField.value = nameField.value.trim();
    const data = new FormData(form);
    busy = true;
    submit.disabled = true;
    submit.classList.add('is-busy');
    label.textContent = 'Отправляем…';
    submitError.hidden = true;
    try {
      try { globalThis.trackGoal?.('form_attempt'); } catch { /* статистика не блокирует заявку */ }
      await sendLead(form.action, data);
      form.querySelectorAll('.quick-field, .quick-consent, .quick-submit, .quick-hint').forEach(el => { el.hidden = true; });
      success.hidden = false;
      success.focus({ preventScroll: true });
      // form_submit — общая цель «заявка принята» для обеих форм; quick_form_success отделяет быструю форму.
      for (const name of ['form_success', 'form_submit', 'quick_form_success']) {
        try { globalThis.trackGoal?.(name); } catch { /* см. выше */ }
      }
    } catch (error) {
      const messages = {
        'rate-limit': 'Сервис просит подождать. Можно написать напрямую в Telegram.',
        rejected: 'Сервис вернул ошибку. Попробуйте позже или напишите в Telegram.',
        unconfirmed: 'Не удалось подтвердить приём. Напишите в Telegram или повторите.',
        timeout: 'Подтверждение не пришло. Возможно, заявка уже дошла — проверьте Telegram.',
        network: 'Нет связи с сервисом. Проверьте интернет или напишите в Telegram.',
      };
      submitError.textContent = messages[error.code] || messages.network;
      submitError.hidden = false;
      submitError.focus();
      busy = false;
      submit.disabled = false;
      submit.classList.remove('is-busy');
      label.textContent = 'Отправить';
    }
  });
  form.noValidate = true;
}

if (typeof document !== 'undefined') {
  initQuiz(document);
  initQuickForm(document);
}
