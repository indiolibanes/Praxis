const view = new URLSearchParams(location.search).get('view');
if (view === 'radar') {
  await import('./radar.js');
} else {
  await import('./praxis.js');
}
