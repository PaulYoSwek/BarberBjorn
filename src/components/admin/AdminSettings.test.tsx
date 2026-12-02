import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { defaultSchedule } from '../../schedule'
import { AdminShell } from './AdminShell'

const { loadServices, saveServices, deleteService, loadTemplates, saveTemplates, loadInbox, loadPublicSchedule } = vi.hoisted(() => ({
  loadServices: vi.fn(),
  deleteService: vi.fn(),
  saveServices: vi.fn(),
  loadTemplates: vi.fn(),
  saveTemplates: vi.fn(),
  loadInbox: vi.fn(),
  loadPublicSchedule: vi.fn(),
}))

vi.mock('../../planning-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../planning-api')>()
  return {
    ...actual,
    loadServices,
    saveServices,
    deleteService,
    loadTemplates,
    saveTemplates,
    loadInbox,
    loadPublicSchedule,
  }
})

const services = [
  { id: 'cut' as const, price: '€30', minutes: 45 },
  { id: 'beard' as const, price: '€15', minutes: 30 },
  { id: 'both' as const, price: '€40', minutes: 75 },
]

const templates = [
  { key: 'thanks' as const, lang: 'nl' as const, subject: 'Afspraak Bjorn’s Barber', body: 'Hoi {{name}}' },
  { key: 'thanks' as const, lang: 'en' as const, subject: 'Appointment Bjorn’s Barber', body: 'Hi {{name}}' },
  { key: 'accepted' as const, lang: 'nl' as const, subject: 'Afspraak bevestigd', body: 'Bevestigd {{name}}' },
  { key: 'accepted' as const, lang: 'en' as const, subject: 'Appointment confirmed', body: 'Confirmed {{name}}' },
  { key: 'declined' as const, lang: 'nl' as const, subject: 'Afspraak niet mogelijk', body: 'Niet mogelijk' },
  { key: 'declined' as const, lang: 'en' as const, subject: 'Could not book that time', body: 'Not possible' },
]

beforeEach(() => {
  loadServices.mockReset()
  saveServices.mockReset()
  deleteService.mockReset()
  deleteService.mockResolvedValue({ ok: true, hidden: true })
  loadTemplates.mockReset()
  saveTemplates.mockReset()
  loadInbox.mockReset()
  loadPublicSchedule.mockReset()
  loadServices.mockResolvedValue(services)
  loadTemplates.mockResolvedValue(templates)
  saveServices.mockResolvedValue({ ok: true })
  saveTemplates.mockResolvedValue({ ok: true })
  loadInbox.mockResolvedValue([])
  loadPublicSchedule.mockResolvedValue(defaultSchedule)
})

test('changing cut minutes to 50 snaps to 45 and saving calls saveServices', async () => {
  render(<AdminShell />)
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  const minutes = await screen.findByLabelText('Knippen minuten')
  const price = screen.getByLabelText('Knippen prijs')
  await userEvent.clear(minutes)
  await userEvent.type(minutes, '50')
  await userEvent.tab()
  expect(minutes).toHaveValue('45')
  await userEvent.clear(price)
  await userEvent.type(price, '€32')
  await userEvent.click(screen.getByRole('button', { name: 'Opslaan' }))
  expect(saveServices).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'cut', price: '€32', minutes: 45, name: { nl: 'Knippen', en: 'Cut' }, sort: 1, active: true }),
    expect.objectContaining({ id: 'beard', price: '€15', minutes: 30, sort: 2 }),
    expect.objectContaining({ id: 'both', price: '€40', minutes: 75, sort: 3 }),
  ])
})

test('saving templates calls saveTemplates with the edited subject', async () => {
  render(<AdminShell />)
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  const subject = await screen.findByLabelText('Bedankt voor je boeking nl onderwerp')
  await userEvent.clear(subject)
  await userEvent.type(subject, 'Tot zo')
  await userEvent.click(screen.getByRole('button', { name: 'Opslaan' }))
  expect(saveTemplates).toHaveBeenCalledWith([
    { key: 'thanks', lang: 'nl', subject: 'Tot zo', body: 'Hoi {{name}}' },
    { key: 'thanks', lang: 'en', subject: 'Appointment Bjorn’s Barber', body: 'Hi {{name}}' },
    { key: 'accepted', lang: 'nl', subject: 'Afspraak bevestigd', body: 'Bevestigd {{name}}' },
    { key: 'accepted', lang: 'en', subject: 'Appointment confirmed', body: 'Confirmed {{name}}' },
    { key: 'declined', lang: 'nl', subject: 'Afspraak niet mogelijk', body: 'Niet mogelijk' },
    { key: 'declined', lang: 'en', subject: 'Could not book that time', body: 'Not possible' },
  ])
})

test('an empty template load does not save seed templates', async () => {
  loadTemplates.mockResolvedValue([])
  render(<AdminShell />)
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sjablonen laden mislukt.')
  await userEvent.clear(await screen.findByLabelText('Knippen minuten'))
  await userEvent.type(screen.getByLabelText('Knippen minuten'), '50')
  await userEvent.click(screen.getByRole('button', { name: 'Opslaan' }))
  await waitFor(() => expect(saveServices).toHaveBeenCalled())
  expect(saveTemplates).not.toHaveBeenCalled()
})

test('a failed template load does not save seed templates', async () => {
  loadTemplates.mockRejectedValue(new Error('permission denied'))
  render(<AdminShell />)
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sjablonen laden mislukt.')
  await userEvent.click(await screen.findByRole('button', { name: 'Opslaan' }))
  await waitFor(() => expect(saveServices).toHaveBeenCalled())
  expect(saveTemplates).not.toHaveBeenCalled()
})

test('a new service gets an id from its name and is saved after the others', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(await screen.findByRole('button', { name: '+ Dienst toevoegen' }))
  await user.type(screen.getByLabelText('Nieuwe dienst naam'), 'Kinderen knippen')
  await user.type(screen.getByLabelText('Kinderen knippen omschrijving'), 'Tot 12 jaar')
  await user.type(screen.getByLabelText('Kinderen knippen prijs'), '17,5')
  await user.tab()
  expect(screen.getByLabelText('Kinderen knippen prijs')).toHaveValue('€17,50')
  await user.clear(screen.getByLabelText('Kinderen knippen minuten'))
  await user.type(screen.getByLabelText('Kinderen knippen minuten'), '20')
  // Hide beard from the site.
  await user.click(screen.getByLabelText('Baard zichtbaar op de website'))
  await user.click(screen.getByRole('button', { name: 'Opslaan' }))
  const saved = saveServices.mock.calls[0][0]
  expect(saved).toHaveLength(4)
  expect(saved[1]).toMatchObject({ id: 'beard', active: false })
  expect(saved[3]).toEqual({
    id: 'kinderen-knippen',
    price: '€17,50',
    minutes: 15,
    name: { nl: 'Kinderen knippen', en: '' },
    detail: { nl: 'Tot 12 jaar', en: '' },
    sort: 4,
    active: true,
  })
  expect(await screen.findByRole('status')).toHaveTextContent('Opgeslagen.')
})

test('a service without a name or price is not saved', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(await screen.findByRole('button', { name: '+ Dienst toevoegen' }))
  await user.click(screen.getByRole('button', { name: 'Opslaan' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Geef elke dienst een naam.')
  expect(saveServices).not.toHaveBeenCalled()
})

test('services can be reordered and a used one is hidden instead of deleted', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(await screen.findByRole('button', { name: 'Knippen + baard omhoog' }))
  await user.click(screen.getByRole('button', { name: 'Knippen verwijderen' }))
  await user.click(screen.getByRole('button', { name: 'Echt verwijderen' }))
  expect(deleteService).toHaveBeenCalledWith('cut')
  expect(await screen.findByRole('status')).toHaveTextContent('Knippen staat op afspraken en is daarom verborgen')
  expect(screen.getByLabelText('Knippen zichtbaar op de website')).not.toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Opslaan' }))
  expect(saveServices.mock.calls[0][0].map((item: { id: string; sort: number }) => [item.id, item.sort])).toEqual([
    ['cut', 1],
    ['both', 2],
    ['beard', 3],
  ])
})

test('a mail can be previewed as it lands in the inbox, with sample data filled in', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(await screen.findByRole('button', { name: 'Bedankt voor je boeking nl voorbeeld' }))
  const dialog = screen.getByRole('dialog', { name: 'Voorbeeld Bedankt voor je boeking nl' })
  expect(dialog).toHaveTextContent('Afspraak Bjorn’s Barber')
  expect(dialog).toHaveTextContent('info@bjornsbarber.nl')
  const frame = screen.getByTitle('Mail Bedankt voor je boeking nl') as HTMLIFrameElement
  expect(frame.getAttribute('srcdoc')).toContain('Hoi Jan')
  expect(frame.getAttribute('srcdoc')).not.toContain('{{name}}')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('the preview follows the text being edited, before saving', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  const body = await screen.findByLabelText('Bedankt voor je boeking en bericht')
  await user.clear(body)
  await user.click(body)
  await user.paste('Hi {{name}}, see you {{date}} at {{time}} for {{service}}.')
  await user.click(screen.getByRole('button', { name: 'Bedankt voor je boeking en voorbeeld' }))
  const frame = screen.getByTitle('Mail Bedankt voor je boeking en') as HTMLIFrameElement
  expect(frame.getAttribute('srcdoc')).toContain('Hi James, see you Friday')
  expect(frame.getAttribute('srcdoc')).toContain('at 14:00 for Cut.')
  expect(saveTemplates).not.toHaveBeenCalled()
})

test('the automatic reminder and review mails can be edited and previewed like the others', async () => {
  const user = userEvent.setup()
  render(<AdminShell />)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  expect(await screen.findByLabelText('Herinnering, een dag vooraf nl onderwerp')).toHaveValue('Herinnering: je afspraak op {{date}} om {{time}}')
  expect(screen.getByText(/Automatisch, 24 uur voor de afspraak/)).toBeInTheDocument()
  expect(screen.getByText(/Elke klant krijgt deze één keer/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Na afloop: alles naar wens? + review nl voorbeeld' }))
  const frame = screen.getByTitle('Mail Na afloop: alles naar wens? + review nl') as HTMLIFrameElement
  expect(frame.getAttribute('srcdoc')).toContain('Schrijf een review op Google')
  expect(frame.getAttribute('srcdoc')).toContain('search.google.com/local/writereview')
  // Untouched starting texts are not written to the database.
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Opslaan' }))
  const saved = saveTemplates.mock.calls[0]?.[0] ?? []
  expect(saved.some((item: { key: string }) => item.key === 'reminder' || item.key === 'review')).toBe(false)
})
