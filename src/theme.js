(() => {
  'use strict';

  const key = 'deadline24.ui.theme.v2';
  const options = [...document.querySelectorAll('input[name="theme"]')];
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Local files may have storage disabled. */ }
  const selected = options.find((option) => option.value === saved) ?? options[0];
  selected.checked = true;
  const menu = document.getElementById('palette');
  const appearance = document.getElementById('appearance');
  appearance.after(menu);
  const native = typeof menu.showPopover === 'function';
  if (!native) menu.hidden = true;
  appearance.addEventListener('click', () => {
    if (native) menu.showPopover();
    else menu.hidden = false;
    options.find(option => option.checked).focus();
  });
  function apply(value) {
    document.documentElement.dataset.theme = value;
    document.querySelector('meta[name="theme-color"]').content =
      getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }
  apply(selected.value);

  function closePalette() {
    if (native) menu.hidePopover();
    else menu.hidden = true;
    appearance.focus();
  }
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      closePalette();
    }
  });

  for (const option of options) {
    option.addEventListener('change', () => {
      apply(option.value);
      closePalette();
      try { localStorage.setItem(key, option.value); } catch { /* Still apply for this session. */ }
    });
  }
})();
