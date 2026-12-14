(() => {
  'use strict';

  const key = 'deadline24.ui.theme.v2';
  const options = [...document.querySelectorAll('input[name="theme"]')];
  let saved;
  try { saved = localStorage.getItem(key); } catch { /* Local files may have storage disabled. */ }
  const selected = options.find((option) => option.value === saved) ?? options[0];
  selected.checked = true;
  const menu = document.getElementById('palette');
  document.getElementById('appearance').addEventListener('click', () => {
    document.getElementById('preferences').close();
    menu.showPopover();
    options.find(option => option.checked).focus();
  });
  function apply(value) {
    document.documentElement.dataset.theme = value;
    document.querySelector('meta[name="theme-color"]').content =
      getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }
  apply(selected.value);

  menu.addEventListener('click', event => {
    if (event.target.closest('label') && event.detail) menu.hidePopover();
  });

  for (const option of options) {
    option.addEventListener('change', () => {
      apply(option.value);
      try { localStorage.setItem(key, option.value); } catch { /* Still apply for this session. */ }
    });
  }
})();
