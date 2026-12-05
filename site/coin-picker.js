export function createCoinPicker({root, input, toggle, menu, getCoins, isFavorite, onFavorite, onSelect}) {
  const list = menu.querySelector('ul');
  const empty = menu.querySelector('.coin-empty');
  let query = '', shown = [], signature = '';

  function favoriteState(button, name) {
    const saved = isFavorite(name);
    button.textContent = saved ? '★' : '☆';
    button.classList.toggle('is-favorite', saved);
    button.setAttribute('aria-pressed', String(saved));
    button.setAttribute('aria-label', `${name}のお気に入り`);
    button.title = `${name}をお気に入り${saved ? 'から外す' : 'に追加'}`;
  }
  function selectedState() {
    for (const button of list.querySelectorAll('.coin-choice')) {
      const selected = button.dataset.coin.toUpperCase() === input.value.trim().toUpperCase();
      button.classList.toggle('is-selected', selected);
      if (selected) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
    }
    for (const button of list.querySelectorAll('.coin-star')) favoriteState(button, button.dataset.coin);
  }
  function focusRow(index) {
    const rows = [...list.children];
    if (!rows.length) return;
    const row = rows[Math.max(0, Math.min(rows.length - 1, index))];
    for (const button of list.querySelectorAll('button')) button.tabIndex = -1;
    for (const button of row.querySelectorAll('button')) button.tabIndex = 0;
    row.querySelector('.coin-choice').focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
  }
  function renderOptions() {
    const coins = [...new Set(getCoins())];
    signature = JSON.stringify([coins, query]);
    shown = coins.filter(name => name.toUpperCase().includes(query.toUpperCase()))
      .sort((a,b) => Number(isFavorite(b)) - Number(isFavorite(a)) || a.localeCompare(b));
    const focused = document.activeElement;
    const focusedCoin = focused?.dataset.coin;
    const focusedStar = focused?.classList.contains('coin-star');
    const scrollTop = menu.scrollTop;
    list.replaceChildren(...shown.map(name => {
      const row = document.createElement('li');
      const choose = document.createElement('button');
      choose.type = 'button'; choose.className = 'coin-choice'; choose.textContent = name;
      choose.dataset.coin = name; choose.tabIndex = -1;
      choose.setAttribute('aria-label', `${name}を選択`);
      choose.addEventListener('click', () => { close(); onSelect(name); input.focus({preventScroll:true}); });
      const star = document.createElement('button');
      star.type = 'button'; star.className = 'coin-star'; star.dataset.coin = name; star.tabIndex = -1;
      favoriteState(star, name);
      // Keep the row in place while the list is open so repeated taps hit the same star.
      star.addEventListener('click', () => { onFavorite(name); favoriteState(star, name); });
      row.append(choose, star); return row;
    }));
    empty.hidden = shown.length > 0;
    selectedState();
    if (focusedCoin) {
      const index = shown.indexOf(focusedCoin);
      if (index >= 0) {
        focusRow(index);
        if (focusedStar) list.children[index].querySelector('.coin-star').focus({preventScroll:true});
      } else input.focus({preventScroll:true});
    }
    menu.scrollTop = scrollTop;
  }
  function open({search = false} = {}) {
    query = search ? input.value.trim() : '';
    menu.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', '銘柄一覧を閉じる');
    menu.scrollTop = 0;
    renderOptions();
  }
  function close({focus = false} = {}) {
    menu.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', '銘柄一覧を開く');
    if (focus) input.focus({preventScroll:true});
  }
  function refresh(force = false) {
    if (menu.hidden) return;
    if (force || signature !== JSON.stringify([[...new Set(getCoins())], query])) renderOptions();
    else selectedState();
  }
  input.addEventListener('click', () => { if (menu.hidden) open(); });
  input.addEventListener('input', () => open({search:true}));
  toggle.addEventListener('click', () => menu.hidden ? open() : close());
  for (const control of [input, toggle]) control.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (menu.hidden) open();
      focusRow(event.key === 'ArrowDown' ? 0 : shown.length - 1);
    } else if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault(); close({focus:true});
    } else if (event.key === 'Enter' && control === input && !menu.hidden) {
      event.preventDefault();
      const name = shown.find(n => n.toUpperCase() === input.value.trim().toUpperCase()) ?? shown[0];
      if (name) { close(); onSelect(name); }
    }
  });
  menu.addEventListener('keydown', event => {
    const index = shown.indexOf(event.target.dataset.coin);
    if (event.key === 'Escape') { event.preventDefault(); close({focus:true}); }
    else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault();
      focusRow(event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1));
    }
  });
  root.addEventListener('focusin', event => {
    const row = event.target.closest('li');
    if (row) {
      for (const button of list.querySelectorAll('button')) button.tabIndex = -1;
      for (const button of row.querySelectorAll('button')) button.tabIndex = 0;
    }
  });
  root.addEventListener('focusout', event => {
    if (event.relatedTarget && !root.contains(event.relatedTarget)) close();
  });
  document.addEventListener('pointerdown', event => { if (!root.contains(event.target)) close(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  return {refresh, close};
}
