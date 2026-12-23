/** Any other address: its own route, so the layout's error page answers it. */
export function loader(): never {
  throw new Response("Not found", { status: 404 });
}

export default () => null;
