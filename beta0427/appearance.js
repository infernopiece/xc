try {
  if (localStorage.getItem('brixoraTheme') !== 'light') document.body.classList.add('dark');
} catch {
  document.body.classList.add('dark');
}
function setChristmas(enabled, save = true) {
  document.documentElement.classList.toggle('christmas', enabled);
  if (save)
    try {
      localStorage.setItem('brixvoChristmas', String(enabled));
    } catch {}
}
let seasonalPreference;
try {
  seasonalPreference = localStorage.getItem('brixvoChristmas');
} catch {}
setChristmas(
  seasonalPreference == null ? new Date().getMonth() === 11 : seasonalPreference === 'true',
  false,
);
