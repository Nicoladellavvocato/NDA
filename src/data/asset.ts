// Absolute URL for a file in public/, honouring the site base ('/NDA').
// Needed wherever a path ends up inside CSS (e.g. style="--m:url(...)"): relative
// url() in a custom property resolves against the stylesheet, not the page.
const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');
export const asset = (path: string) => BASE + path.replace(/^\//, '');
