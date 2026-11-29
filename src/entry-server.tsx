import { renderToReadableStream } from "react-dom/server"
import { StaticRouter } from "react-router-dom"
import App from "./App"

/** Render the actual page at build time, including lazy route components. */
export async function render(path: string) {
  let failure: unknown
  const stream = await renderToReadableStream(
    <StaticRouter location={path}><App /></StaticRouter>,
    { onError(error) { failure = error } },
  )
  await stream.allReady
  const html = await new Response(stream).text()
  if (failure) throw failure
  return html
}
