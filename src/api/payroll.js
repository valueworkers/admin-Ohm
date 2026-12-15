import api from './axiosClient'

const asList = (data) => {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.results)) return data.results
  if (Array.isArray(data?.data?.results)) return data.data.results
  if (Array.isArray(data?.data)) return data.data
  return []
}

const unwrap = (data) => data?.data || data

const tenantOpts = (tenantSlug) => {
  const slug = String(tenantSlug || '').trim()
  if (!slug) throw new Error('Select a tenant first so X-Tenant can be sent.')
  return { xTenant: slug }
}

const requireId = (id, label) => {
  const v = String(id ?? '').trim()
  if (!v) throw new Error(`${label} id is required.`)
  return v
}

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const num = (v) => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export const normalizeEmployeePayroll = (row = {}) => {
  const fullName = [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(' ')
  const terminated =
    Boolean(row.is_terminated) ||
    Boolean(row.employee_profile?.is_terminated) ||
    String(row.status || row.employment_status || '')
      .toLowerCase()
      .includes('terminat')
  const rawActive = row.is_active ?? row.active ?? row.employee_profile?.is_active
  let active = true
  if (terminated) {
    active = false
  } else if (typeof rawActive === 'boolean') {
    active = rawActive
  } else if (rawActive == null || rawActive === '') {
    active = true
  } else {
    const s = String(rawActive).trim().toLowerCase()
    active = !(s === 'false' || s === '0' || s === 'inactive' || s === 'no')
  }
  return {
    id: String(row.id ?? ''),
    name: fullName || row.name || 'Employee',
    employeeId: String(row.employee_id || row.employee_profile?.employee_id || ''),
    email: String(row.email || ''),
    mobile: String(row.phone_number || row.mobile_number || row.phone || ''),
    isActive: active,
    isTerminated: terminated,
    category: String(
      row.employee_category ||
        row.employee_profile?.category ||
        row.category ||
        '',
    ),
    vendorName: String(
      row.vendor_name || row.employee_profile?.vendor_name || '',
    ),
    basicSalary: num(row.basic_salary),
    pfAmount: num(row.pf_amount),
    esiAmount: num(row.esi_amount),
    recentPayment: num(row.recent_payment),
    payoutMode: String(row.payout_mode || row.salary_mode || ''),
    effectiveDate: String(row.effective_date || ''),
    raw: row,
  }
}

export const normalizeSalaryStructure = (row = {}) => {
  const amount = num(row.amount)
  const pf = num(row.pf_amount) ?? 0
  const esi = num(row.esi_amount) ?? 0
  const finalSalary = num(row.final_salary) ?? (amount != null ? amount : null)
  return {
    id: String(row.id ?? ''),
    userId: String(row.user ?? row.user_id ?? ''),
    salaryType: String(row.salary_type || 'MONTHLY').toUpperCase(),
    changeType: String(row.change_type || 'BASE_SALARY').toUpperCase(),
    amount,
    pfAmount: pf,
    esiAmount: esi,
    finalSalary,
    salaryMode: String(row.salary_mode || row.payout_mode || ''),
    effectiveFrom: String(row.effective_from || ''),
    updatedAt: String(row.updated_at || row.modified_at || ''),
    raw: row,
  }
}

export const normalizeSalaryReport = (row = {}) => {
  const start = String(row.start_date || row.payment_period_start || '')
  const end = String(row.end_date || row.payment_period_end || '')
  const monthKey =
    String(row.period_month || '').slice(0, 7) ||
    (start.match(/^(\d{4}-\d{2})/) || [])[1] ||
    (end.match(/^(\d{4}-\d{2})/) || [])[1] ||
    ''
  const present = num(row.present_days) ?? 0
  const absent = num(row.absent_days) ?? 0
  const halfDay = num(row.half_day_count ?? row.half_days) ?? 0
  const paidLeave = num(row.paid_leave_days) ?? 0
  const payableDays =
    num(row.total_payable_days ?? row.payable_days) ?? present + halfDay * 0.5 + paidLeave
  const totalPayable = num(row.total_payable_amount ?? row.payable_amount) ?? 0
  const paidAmount = num(row.amount_paid ?? row.paid_amount ?? row.total_paid) ?? 0
  const advance = num(row.advance_amount ?? row.advance) ?? 0
  const loan = num(row.loan_amount ?? row.loan) ?? 0
  return {
    id: String(row.id ?? ''),
    userId: String(row.user ?? row.user_id ?? ''),
    monthKey,
    startDate: start,
    endDate: end,
    present,
    absent,
    halfDay,
    paidLeave,
    payableDays,
    advance,
    loan,
    totalPayable,
    paidAmount,
    isFinalized: Boolean(row.is_finalized),
    raw: row,
  }
}

const matchesPayrollStatus = (row, isActive) => {
  if (isActive === true) return row.isActive !== false && !row.isTerminated
  if (isActive === false) return row.isActive === false || row.isTerminated
  return true
}

const matchesPayrollCategory = (row, category) => {
  if (!category) return true
  return String(row.category || '').toUpperCase() === String(category).toUpperCase()
}

/** List endpoint has no documented is_active filter — fetch pages then filter locally. */
const fetchAllEmployeePayrollPages = async (tenantSlug, params = {}) => {
  const pageSize = 100
  const collected = []
  let page = 1
  let guard = 0
  while (guard < 40) {
    guard += 1
    const { data } = await api.get('api/payroll/employee-payroll/', {
      ...tenantOpts(tenantSlug),
      params: cleanParams({
        page,
        page_size: pageSize,
        search: params.search,
        q: params.search,
        ordering: params.ordering,
        // send in case backend supports it later; OAS does not document it
        is_active:
          params.isActive === true || params.isActive === 'true'
            ? 'true'
            : params.isActive === false || params.isActive === 'false'
              ? 'false'
              : undefined,
        category: params.category,
        employee_profile__category: params.category,
      }),
    })
    const batch = asList(data).map(normalizeEmployeePayroll).filter((r) => r.id)
    collected.push(...batch)
    if (!data?.next || batch.length === 0) break
    page += 1
  }
  return collected
}

export const fetchEmployeePayroll = async (tenantSlug, params = {}) => {
  const wantActive =
    params.isActive === true || params.isActive === 'true'
      ? true
      : params.isActive === false || params.isActive === 'false'
        ? false
        : undefined
  const page = Number(params.page) || 1
  const pageSize = Number(params.pageSize) || 20
  const needsLocalFilter = wantActive !== undefined || Boolean(params.category)

  // Status/category are not reliable on the API — load + filter, then paginate locally.
  if (needsLocalFilter) {
    const all = await fetchAllEmployeePayrollPages(tenantSlug, params)
    const filtered = all.filter(
      (r) => matchesPayrollStatus(r, wantActive) && matchesPayrollCategory(r, params.category),
    )
    const start = (page - 1) * pageSize
    const results = filtered.slice(start, start + pageSize)
    const count = filtered.length
    return {
      results,
      count,
      next: start + pageSize < count ? 'local' : null,
      previous: page > 1 ? 'local' : null,
      page,
      totalPages: Math.max(1, Math.ceil(count / pageSize) || 1),
    }
  }

  const { data } = await api.get('api/payroll/employee-payroll/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      search: params.search,
      q: params.search,
      ordering: params.ordering,
    }),
  })
  const results = asList(data).map(normalizeEmployeePayroll).filter((r) => r.id)
  const count = Number(data?.count)
  return {
    results,
    count: Number.isFinite(count) ? count : results.length,
    next: data?.next || null,
    previous: data?.previous || null,
    page: data?.current_page ?? page,
    totalPages:
      data?.total_pages ??
      Math.max(1, Math.ceil((Number.isFinite(count) ? count : results.length) / pageSize)),
  }
}

export const fetchEmployeePayrollDetail = async (tenantSlug, tenantUserId) => {
  const id = requireId(tenantUserId, 'Employee')
  const { data } = await api.get(
    `api/payroll/employee-payroll/${id}/`,
    tenantOpts(tenantSlug),
  )
  return normalizeEmployeePayroll(unwrap(data))
}

export const fetchSalaryStructures = async (tenantSlug, { userId } = {}) => {
  const { data } = await api.get('api/payroll/salary-structures/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({ user_id: userId, user: userId }),
  })
  return asList(data).map(normalizeSalaryStructure).filter((r) => r.id)
}

export const createSalaryStructure = async (tenantSlug, payload, { userId } = {}) => {
  const body = {
    salary_type: payload.salary_type,
    change_type: payload.change_type,
    pf_amount: payload.pf_amount,
    esi_amount: payload.esi_amount,
    amount: payload.amount,
    effective_from: payload.effective_from,
  }
  const uid = userId || payload.user
  const { data } = await api.post('api/payroll/salary-structures/', body, {
    ...tenantOpts(tenantSlug),
    params: cleanParams({ user_id: uid }),
  })
  return normalizeSalaryStructure(unwrap(data))
}

export const updateSalaryStructure = async (tenantSlug, structureId, payload) => {
  const id = requireId(structureId, 'Salary structure')
  const body = {
    salary_type: payload.salary_type,
    change_type: payload.change_type,
    pf_amount: payload.pf_amount,
    esi_amount: payload.esi_amount,
    amount: payload.amount,
    effective_from: payload.effective_from,
  }
  const { data } = await api.patch(
    `api/payroll/salary-structures/${id}/`,
    body,
    tenantOpts(tenantSlug),
  )
  return normalizeSalaryStructure(unwrap(data))
}

export const deleteSalaryStructure = async (tenantSlug, structureId) => {
  const id = requireId(structureId, 'Salary structure')
  await api.delete(`api/payroll/salary-structures/${id}/`, tenantOpts(tenantSlug))
}

export const refreshSalaryReports = async (tenantSlug, userId) => {
  const id = requireId(userId, 'Employee')
  const { data } = await api.post(
    'api/payroll/reports/refresh/',
    { user_id: Number.isFinite(Number(id)) ? Number(id) : id },
    tenantOpts(tenantSlug),
  )
  return unwrap(data)
}

/** GET /api/payroll/reports/?user_id= — payroll / payout history for an employee. */
export const fetchSalaryReports = async (tenantSlug, params = {}) => {
  const { data } = await api.get('api/payroll/reports/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      user_id: params.userId,
      start_date: params.startDate,
      end_date: params.endDate,
      is_finalized: params.isFinalized,
      ordering: params.ordering,
    }),
  })
  return asList(data).map(normalizeSalaryReport).filter((r) => r.id || r.monthKey)
}

/** Payroll History: GET /api/payroll/reports/?user_id={userId} */
export const fetchSalaryReportById = async (tenantSlug, userId) => {
  const id = requireId(userId, 'Employee')
  return fetchSalaryReports(tenantSlug, { userId: id })
}

export const finalizeSalaryReport = async (tenantSlug, reportId) => {
  const id = requireId(reportId, 'Salary report')
  const { data } = await api.post(
    `api/payroll/reports/${id}/finalize/`,
    {},
    tenantOpts(tenantSlug),
  )
  return unwrap(data)
}

export const normalizeSalaryTransaction = (row = {}) => {
  const amount = num(row.amount_paid ?? row.amount ?? row.paid_amount)
  const split =
    row.split && typeof row.split === 'object' && !Array.isArray(row.split) ? row.split : {}
  const startDate = String(row.start_date || row.payment_period_start || '')
  const endDate = String(row.end_date || row.payment_period_end || '')
  const monthKey =
    (startDate.match(/^(\d{4}-\d{2})/) || [])[1] ||
    (endDate.match(/^(\d{4}-\d{2})/) || [])[1] ||
    ''
  return {
    id: String(row.id ?? ''),
    transactionId: String(row.transaction_id || ''),
    employeeName: String(row.employee_name || row.name || ''),
    employeeId: String(row.employee_id || ''),
    phoneNumber: String(row.phone_number || row.mobile || ''),
    userId: String(row.user ?? row.user_id ?? ''),
    salaryReportId: String(row.salary_report_id ?? row.salary_report ?? ''),
    startDate,
    endDate,
    monthKey,
    amountPaid: amount,
    paymentMethod: String(row.payment_method || ''),
    paymentReference: String(row.payment_reference || row.reference || ''),
    paidAt: String(row.paid_at || row.payment_date || row.created_at || ''),
    processedAt: String(row.processed_at || ''),
    basic: num(split.basic ?? row.basic),
    pf: num(split.pf ?? row.pf_amount ?? row.pf),
    esi: num(split.esi ?? row.esi_amount ?? row.esi),
    other: num(split.other ?? row.other),
    note: String(row.note || row.remarks || ''),
    status: String(row.status || ''),
    createdAt: String(row.created_at || ''),
    raw: row,
  }
}

/**
 * GET /api/payroll/salary-transactions/
 * Staff Payouts list — params match OHM Transaction.jsx port guide.
 */
export const fetchSalaryTransactions = async (tenantSlug, params = {}) => {
  const page = Number(params.page) || 1
  const pageSize = Number(params.pageSize) || 20
  const userId = params.userId || params.user
  const { data } = await api.get('api/payroll/salary-transactions/', {
    ...tenantOpts(tenantSlug),
    params: cleanParams({
      page,
      page_size: pageSize,
      search: params.search,
      user: userId,
      payment_method: params.paymentMethod,
      status: params.status,
      salary_report__start_date: params.startDate || params.salaryReportStartDate,
      salary_report__end_date: params.endDate || params.salaryReportEndDate,
      ordering: params.ordering,
    }),
  })
  const results = asList(data).map(normalizeSalaryTransaction).filter((r) => r.id)
  const count = Number(data?.count)
  const resolvedCount = Number.isFinite(count) ? count : results.length
  return {
    results,
    count: resolvedCount,
    next: data?.next || null,
    previous: data?.previous || null,
    page: Number(data?.current_page) || page,
    totalPages:
      Number(data?.total_pages) ||
      Math.max(1, Math.ceil(resolvedCount / pageSize) || 1),
  }
}

/** GET /api/payroll/salary-transactions/:id/ */
export const fetchSalaryTransactionById = async (tenantSlug, transactionId) => {
  const id = requireId(transactionId, 'Salary transaction')
  const { data } = await api.get(
    `api/payroll/salary-transactions/${id}/`,
    tenantOpts(tenantSlug),
  )
  return normalizeSalaryTransaction(unwrap(data))
}

export const createSalaryTransaction = async (tenantSlug, payload) => {
  const { data } = await api.post(
    'api/payroll/salary-transactions/',
    payload,
    tenantOpts(tenantSlug),
  )
  return normalizeSalaryTransaction(unwrap(data))
}
