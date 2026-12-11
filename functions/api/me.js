export async function onRequestGet({ data }) {
  return new Response(JSON.stringify({ email: data.user.email }));
}
