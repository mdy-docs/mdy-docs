// Replaces the list of steps with a map that has a marker for each one.
const list = document.getElementById('map');
const steps = [...list.children].map((li) => ({ name: li.textContent, at: [li.dataset.lat, li.dataset.lng] }));
const box = document.createElement('div');
box.id = 'map';
list.replaceWith(box);

const map = L.map(box, { scrollWheelZoom: false }).fitBounds(steps.map((s) => s.at), { padding: [40, 40] });
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
for (const s of steps) L.marker(s.at, { title: s.name, alt: s.name }).addTo(map).bindPopup(s.name);
