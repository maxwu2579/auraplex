// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Domain } from '@hcengineering/core'
import departments, { type Problem } from '@hcengineering/departments'
import { ArrOf, Hidden, Model, Prop, TypeNumber, TypeString } from '@hcengineering/model'
import core, { TDoc } from '@hcengineering/model-core'

@Model(departments.class.Problem, core.class.Doc, 'problems' as Domain)
export class TProblem extends TDoc implements Problem {
  @Hidden() @Prop(TypeNumber(), departments.string.ProblemDetail) sequence!: number
  @Hidden() number!: string
  @Hidden() description!: string
  @Hidden() reporter!: Problem['reporter']
  @Hidden() reporterDepartment?: Problem['reporterDepartment']
  @Hidden() department!: Problem['department']
  @Hidden() departmentName!: string
  @Hidden() previousDepartments!: Problem['previousDepartments']
  @Hidden() informed!: Problem['informed']
  @Hidden() assignee?: Problem['assignee']
  @Hidden() source?: Problem['source']
  @Hidden() attachments!: Problem['attachments']
  @Hidden() @Prop(ArrOf(TypeString()), departments.string.ProblemAttachments) files!: string[]
  @Hidden() status!: Problem['status']
  @Hidden() resolvedBy?: Problem['resolvedBy']
  @Hidden() resolution?: string
  @Hidden() history!: Problem['history']
  @Hidden() revision!: number
}
