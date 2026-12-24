import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Layout } from './Layout'

beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}')) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const renderLayout = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <Routes><Route element={<Layout />}><Route index element={<p>Now page</p>} /><Route path="cities" element={<p>Cities page</p>} /></Route></Routes>
    </MemoryRouter>
  </QueryClientProvider>)

describe('Layout: phone menu', () => {
  it('opens, goes to the chosen page and closes again', () => {
    renderLayout()
    expect(screen.getAllByRole('link', { name: 'Cities' })).toHaveLength(1)     // the desktop link
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.click(screen.getAllByRole('link', { name: 'Cities' })[1])
    expect(screen.getByText('Cities page')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open menu' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('closes with Escape', () => {
    renderLayout()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeTruthy()
  })
})
