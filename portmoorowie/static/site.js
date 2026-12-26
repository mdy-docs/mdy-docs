// Opens album photos over the page. Without this they are plain links.
const photos = [...document.querySelectorAll('.photos a')];
if (photos.length) {
  const viewer = document.createElement('dialog');
  viewer.className = 'viewer';
  viewer.innerHTML = `
    <img alt=""><p></p>
    <button data-step="-1" aria-label="Previous photo">‹</button>
    <button data-step="1" aria-label="Next photo">›</button>
    <button data-close aria-label="Close">×</button>`;
  document.body.append(viewer);

  let at = 0;
  const show = (i) => {
    at = (i + photos.length) % photos.length;
    viewer.querySelector('img').src = photos[at].href;
    viewer.querySelector('img').alt = photos[at].querySelector('img').alt;
    viewer.querySelector('p').textContent = photos[at].title;
  };

  photos.forEach((a, i) => a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    show(i);
    viewer.showModal();
  }));
  viewer.addEventListener('click', (e) => {
    if (e.target.dataset.step) show(at + Number(e.target.dataset.step));
    else if (e.target.tagName !== 'IMG') viewer.close();
  });
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
}
