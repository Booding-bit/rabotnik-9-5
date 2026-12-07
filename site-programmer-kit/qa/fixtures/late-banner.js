// Вставляет высокий баннер над содержимым уже после первой отрисовки: всё ниже прыгает вниз.
var b = document.createElement('div');
b.className = 'late-banner';
b.textContent = 'Акция! Этот баннер появился позже и сдвинул страницу.';
document.querySelector('main').insertBefore(b, document.querySelector('main').firstChild);
