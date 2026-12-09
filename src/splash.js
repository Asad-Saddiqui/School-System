// Called by the app with the school's own name and logo (works before the database is opened).
window.setBrand = function (name, logo) {
  if (name) document.getElementById('name').textContent = name;
  if (logo) document.getElementById('logo').src = logo;
};
