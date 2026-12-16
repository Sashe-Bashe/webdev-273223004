// The hash belongs to the router. A native fragment change would replace the page.
export function bindSkip(link, main) {
  link.addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
}
