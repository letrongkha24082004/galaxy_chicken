import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))

test('responsive header và sidebar render mà không có lỗi runtime', async (context) => {
  const vite = await createServer({
    root: projectRoot,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true }
  })
  context.after(() => vite.close())

  const [
    { default: Header },
    { default: Sidebar },
    { AuthProvider }
  ] = await Promise.all([
    vite.ssrLoadModule('/src/components/Header/Header.jsx'),
    vite.ssrLoadModule('/src/components/Sidebar/Sidebar.jsx'),
    vite.ssrLoadModule('/src/context/AuthContext.jsx')
  ])

  const shell = React.createElement(
    MemoryRouter,
    null,
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        'div',
        null,
        React.createElement(Sidebar),
        React.createElement(Header)
      )
    )
  )

  assert.doesNotThrow(() => renderToString(shell))
})
