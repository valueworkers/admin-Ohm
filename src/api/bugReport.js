import api from './axiosClient'

const unwrap = (data) => data?.data || data

const asList = (data) => {
  const raw = unwrap(data)
  if (Array.isArray(raw?.results)) return { count: Number(raw.count) || raw.results.length, results: raw.results }
  if (Array.isArray(raw)) return { count: raw.length, results: raw }
  if (Array.isArray(data?.results)) return { count: Number(data.count) || data.results.length, results: data.results }
  return { count: 0, results: [] }
}

const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== 'all'),
  )

const requireId = (id, label = 'Record') => {
  const v = String(id ?? '').trim()
  if (!v) throw new Error(`${label} id is required.`)
  return v
}

/* ---------- Modules ---------- */

export const normalizeModule = (row = {}) => ({
  ...row,
  id: String(row.id ?? row.module_id ?? ''),
  module_no: Number(row.module_no) || 0,
  name: row.name || '',
  phase: Number(row.phase) || 0,
  complexity: row.complexity || '',
  tech_stack: row.tech_stack || '',
  is_new: Boolean(row.is_new),
  features: Array.isArray(row.features) ? row.features : [],
})

export const fetchBugModules = async (params = {}) => {
  const { data } = await api.get('api/bug-report/modules/', {
    params: cleanParams({
      phase: params.phase,
      complexity: params.complexity,
      is_new: params.is_new,
      search: params.search,
      ordering: params.ordering,
      page: params.page || 1,
      page_size: params.pageSize || 50,
    }),
  })
  const { count, results } = asList(data)
  return { count, results: results.map(normalizeModule) }
}

export const fetchBugModule = async (moduleId) => {
  const id = requireId(moduleId, 'Module')
  const { data } = await api.get(`api/bug-report/modules/${id}/`)
  return normalizeModule(unwrap(data))
}

export const createBugModule = async (form) => {
  const body = {
    module_no: Number(form.module_no) || 0,
    name: String(form.name || '').trim(),
    phase: Number(form.phase) || 1,
    complexity: String(form.complexity || 'Medium'),
    tech_stack: String(form.tech_stack || '').trim(),
    is_new: Boolean(form.is_new),
  }
  const { data } = await api.post('api/bug-report/modules/', body)
  return normalizeModule(unwrap(data))
}

export const updateBugModule = async (moduleId, form) => {
  const id = requireId(moduleId, 'Module')
  const body = {
    module_no: Number(form.module_no) || 0,
    name: String(form.name || '').trim(),
    phase: Number(form.phase) || 1,
    complexity: String(form.complexity || 'Medium'),
    tech_stack: String(form.tech_stack || '').trim(),
    is_new: Boolean(form.is_new),
  }
  const { data } = await api.put(`api/bug-report/modules/${id}/`, body)
  return normalizeModule(unwrap(data))
}

export const deleteBugModule = async (moduleId) => {
  const id = requireId(moduleId, 'Module')
  await api.delete(`api/bug-report/modules/${id}/`)
  return { id }
}

export const fetchBugModulesSummary = async () => {
  const { data } = await api.get('api/bug-report/modules/summary/')
  return unwrap(data) || {}
}

/* ---------- Features ---------- */

export const normalizeFeature = (row = {}) => ({
  ...row,
  id: String(row.id ?? row.pk ?? ''),
  module_no: Number(row.module_no) || 0,
  feature_id: row.feature_id || '',
  name: row.name || '',
  group: row.group || '',
  notes: row.notes || '',
  regulations: row.regulations || '',
  tech_integration: row.tech_integration || '',
  priority: row.priority || 'P1',
  complexity: row.complexity || 'Medium',
  status: row.status || 'Planned',
  sort_order: Number(row.sort_order) || 0,
})

export const fetchBugFeatures = async (params = {}) => {
  const { data } = await api.get('api/bug-report/features/', {
    params: cleanParams({
      module_no: params.module_no,
      phase: params.phase,
      group: params.group,
      priority: params.priority,
      complexity: params.complexity,
      status: params.status,
      has_feature_id: params.has_feature_id,
      search: params.search,
      ordering: params.ordering,
      page: params.page || 1,
      page_size: params.pageSize || 50,
    }),
  })
  const { count, results } = asList(data)
  return { count, results: results.map(normalizeFeature) }
}

export const createBugFeature = async (form) => {
  const body = {
    module_no: Number(form.module_no) || 0,
    feature_id: String(form.feature_id || '').trim(),
    name: String(form.name || '').trim(),
    group: String(form.group || '').trim(),
    notes: String(form.notes || ''),
    regulations: String(form.regulations || ''),
    tech_integration: String(form.tech_integration || ''),
    priority: String(form.priority || 'P1'),
    complexity: String(form.complexity || 'Medium'),
    status: String(form.status || 'Planned'),
    sort_order: Number(form.sort_order) || 0,
  }
  const { data } = await api.post('api/bug-report/features/', body)
  return normalizeFeature(unwrap(data))
}

export const updateBugFeature = async (featureId, form) => {
  const id = requireId(featureId, 'Feature')
  const body = {
    module_no: Number(form.module_no) || 0,
    feature_id: String(form.feature_id || '').trim(),
    name: String(form.name || '').trim(),
    group: String(form.group || '').trim(),
    notes: String(form.notes || ''),
    regulations: String(form.regulations || ''),
    tech_integration: String(form.tech_integration || ''),
    priority: String(form.priority || 'P1'),
    complexity: String(form.complexity || 'Medium'),
    status: String(form.status || 'Planned'),
    sort_order: Number(form.sort_order) || 0,
  }
  const { data } = await api.put(`api/bug-report/features/${id}/`, body)
  return normalizeFeature(unwrap(data))
}

export const patchBugFeatureStatus = async (featureId, status) => {
  const id = requireId(featureId, 'Feature')
  const { data } = await api.patch(`api/bug-report/features/${id}/`, { status })
  return normalizeFeature(unwrap(data))
}

export const deleteBugFeature = async (featureId) => {
  const id = requireId(featureId, 'Feature')
  await api.delete(`api/bug-report/features/${id}/`)
  return { id }
}

/* ---------- Integrations ---------- */

export const normalizeIntegration = (row = {}) => ({
  ...row,
  id: String(row.id ?? ''),
  name: row.name || '',
  integration_type: row.integration_type || '',
  purpose: row.purpose || '',
  used_in: row.used_in || '',
  protocol: row.protocol || '',
  status: row.status || 'Planned',
  sort_order: Number(row.sort_order) || 0,
})

export const fetchBugIntegrations = async (params = {}) => {
  const { data } = await api.get('api/bug-report/integrations/', {
    params: cleanParams({
      integration_type: params.integration_type,
      used_in: params.used_in,
      status: params.status,
      protocol: params.protocol,
      search: params.search,
      ordering: params.ordering,
      page: params.page || 1,
      page_size: params.pageSize || 50,
    }),
  })
  const { count, results } = asList(data)
  return { count, results: results.map(normalizeIntegration) }
}

export const createBugIntegration = async (form) => {
  const body = {
    name: String(form.name || '').trim(),
    integration_type: String(form.integration_type || '').trim(),
    purpose: String(form.purpose || '').trim(),
    used_in: String(form.used_in || '').trim(),
    protocol: String(form.protocol || '').trim(),
    status: String(form.status || 'Planned'),
    sort_order: Number(form.sort_order) || 0,
  }
  const { data } = await api.post('api/bug-report/integrations/', body)
  return normalizeIntegration(unwrap(data))
}

export const updateBugIntegration = async (integrationId, form) => {
  const id = requireId(integrationId, 'Integration')
  const body = {
    name: String(form.name || '').trim(),
    integration_type: String(form.integration_type || '').trim(),
    purpose: String(form.purpose || '').trim(),
    used_in: String(form.used_in || '').trim(),
    protocol: String(form.protocol || '').trim(),
    status: String(form.status || 'Planned'),
    sort_order: Number(form.sort_order) || 0,
  }
  const { data } = await api.put(`api/bug-report/integrations/${id}/`, body)
  return normalizeIntegration(unwrap(data))
}

export const deleteBugIntegration = async (integrationId) => {
  const id = requireId(integrationId, 'Integration')
  await api.delete(`api/bug-report/integrations/${id}/`)
  return { id }
}

/* ---------- Bug reports ---------- */

export const normalizeBugReport = (row = {}) => ({
  ...row,
  id: String(row.id ?? ''),
  title: row.title || '',
  description: row.description || '',
  steps_to_reproduce: row.steps_to_reproduce || '',
  expected_result: row.expected_result || '',
  actual_result: row.actual_result || '',
  module_no: Number(row.module_no) || 0,
  feature: row.feature ?? null,
  severity: String(row.severity || 'medium').toLowerCase(),
  status: row.status || '',
  page_url: row.page_url || '',
  assignee: row.assignee || '',
  reporter: row.reporter || '',
  created_at: row.created_at || '',
})

export const fetchBugReports = async (params = {}) => {
  const { data } = await api.get('api/bug-report/bug-reports/', {
    params: cleanParams({
      status: params.status,
      severity: params.severity,
      module_no: params.module_no,
      feature: params.feature,
      assignee: params.assignee,
      reporter: params.reporter,
      reported_from_tenant: params.reported_from_tenant,
      created_after: params.created_after,
      created_before: params.created_before,
      search: params.search,
      ordering: params.ordering || '-created_at',
      page: params.page || 1,
      page_size: params.pageSize || 50,
    }),
  })
  const { count, results } = asList(data)
  return { count, results: results.map(normalizeBugReport) }
}

export const createBugReport = async (form) => {
  const body = {
    title: String(form.title || '').trim(),
    description: String(form.description || '').trim(),
    steps_to_reproduce: String(form.steps_to_reproduce || '').trim(),
    expected_result: String(form.expected_result || '').trim(),
    actual_result: String(form.actual_result || '').trim(),
    module_no: Number(form.module_no) || 0,
    feature: form.feature || null,
    severity: String(form.severity || 'medium').toLowerCase(),
    page_url: String(form.page_url || '').trim(),
  }
  const { data } = await api.post('api/bug-report/bug-reports/', body)
  return normalizeBugReport(unwrap(data))
}

export const updateBugReport = async (bugReportId, form) => {
  const id = requireId(bugReportId, 'Bug report')
  const body = {
    title: String(form.title || '').trim(),
    description: String(form.description || '').trim(),
    steps_to_reproduce: String(form.steps_to_reproduce || '').trim(),
    expected_result: String(form.expected_result || '').trim(),
    actual_result: String(form.actual_result || '').trim(),
    module_no: Number(form.module_no) || 0,
    feature: form.feature || null,
    severity: String(form.severity || 'medium').toLowerCase(),
    page_url: String(form.page_url || '').trim(),
  }
  const { data } = await api.put(`api/bug-report/bug-reports/${id}/`, body)
  return normalizeBugReport(unwrap(data))
}

export const deleteBugReport = async (bugReportId) => {
  const id = requireId(bugReportId, 'Bug report')
  await api.delete(`api/bug-report/bug-reports/${id}/`)
  return { id }
}

export const fetchBugReportsSummary = async () => {
  const { data } = await api.get('api/bug-report/bug-reports/summary/')
  return unwrap(data) || {}
}
