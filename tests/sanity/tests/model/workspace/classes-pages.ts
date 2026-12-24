import { expect, type Locator, type Page } from '@playwright/test'

export class ClassesPage {
  readonly page: Page

  constructor (page: Page) {
    this.page = page
  }

  // Often used classes are listed above once more: look in the full list only
  classes = (): Locator => this.page.locator('#navGroup-classes')
  member = (): Locator => this.classes().getByRole('button', { name: 'Member', exact: true })
  contact = (): Locator => this.classes().getByRole('button', { name: 'Contact' })
  person = (): Locator => this.classes().getByRole('button', { name: 'Person' })
  employee = (): Locator => this.classes().getByRole('button', { name: 'Employee' })
  worker = (): Locator => this.classes().getByRole('button', { name: 'Worker' })
  talent = (): Locator => this.classes().getByRole('button', { name: 'Talent' })
  company = (): Locator => this.classes().getByRole('button', { name: 'Company' })
  customer = (): Locator => this.classes().getByRole('button', { name: 'Customer' })
  vacancy = (): Locator => this.classes().getByRole('button', { name: 'Vacancy', exact: true })
  defaultVacancy = (): Locator => this.classes().getByRole('button', { name: 'Default vacancy', exact: true })
  funnel = (): Locator => this.classes().getByRole('button', { name: 'Funnel', exact: true })
  defaultFunnel = (): Locator => this.classes().getByRole('button', { name: 'Default funnel' })
  project = (): Locator => this.classes().getByRole('button', { name: 'Project', exact: true })
  classicProject = (): Locator => this.classes().getByRole('button', { name: 'Classic project', exact: true })
  board = (): Locator => this.classes().getByRole('button', { name: 'Board' })
  task = (): Locator => this.classes().getByRole('button', { name: 'Task' })
  application = (): Locator => this.classes().getByRole('button', { name: 'Application' })
  applicant = (): Locator => this.classes().getByRole('button', { name: 'Applicant' })
  lead = (): Locator => this.classes().getByRole('button', { name: 'Lead' })
  issue = (): Locator => this.classes().getByRole('button', { name: 'Issue' })
  card = (): Locator => this.classes().getByRole('button', { name: 'Card' })
  product = (): Locator => this.classes().getByRole('button', { name: 'Product' })

  async checkIfClassesExists (): Promise<void> {
    await expect(this.member()).toBeVisible()
    await expect(this.contact()).toBeVisible()
    await expect(this.person()).toBeVisible()
    await expect(this.employee()).toBeVisible()
    await expect(this.worker()).toBeVisible()
    await expect(this.talent()).toBeVisible()
    await expect(this.company()).toBeVisible()
    await expect(this.customer()).toBeVisible()
    await expect(this.vacancy()).toBeVisible()
    await expect(this.defaultVacancy()).toBeVisible()
    await expect(this.funnel()).toBeVisible()
    await expect(this.defaultFunnel()).toBeVisible()
    await expect(this.project()).toBeVisible()
    await expect(this.classicProject()).toBeVisible()
    await expect(this.board()).toBeVisible()
    await expect(this.task()).toBeVisible()
    await expect(this.application()).toBeVisible()
    await expect(this.applicant()).toBeVisible()
    await expect(this.lead().nth(0)).toBeVisible()
    await expect(this.lead().nth(1)).toBeVisible()
    await expect(this.issue().nth(0)).toBeVisible()
    await expect(this.issue().nth(1)).toBeVisible()
    await expect(this.product()).toBeVisible()
  }
}
