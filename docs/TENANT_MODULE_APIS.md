# Tenant Info — API endpoints, bodies, filters & sort

Reference for porting **Tenant Info** modules to another project.  
Source of truth: `src/api/*` + matching pages under `src/pages/`.

## Common conventions

| Concern | Pattern |
|---|---|
| Base URL | `VITE_BASEURL_CARE` (axios `src/api/axiosClient.js`) |
| Auth | `Authorization: Bearer <access_token>` |
| Tenant scope | Header `X-Tenant: <tenantSlug>` via `config.xTenant` / `tenantOpts(slug)` |
| Pagination | Query `page`, `page_size` (backend often caps at **100**) |
| List shape | Prefer `data.results` (+ `count`, `next`, `previous`); also accept bare array / `data.data` |
| Empty filter values | Client strips `''`, `null`, `'all'` before send (`cleanParams`) |
| Ordering | Django-style: `field` asc, `-field` desc |

---

## 1. Venues

**Files:** `src/api/catalog.js` · `src/pages/VenuesPage.jsx`  
**Route:** `/ops/venues` · featureKey `venues`

| Method | Path | Notes |
|---|---|---|
| GET | `/api/catalog/venues/` | List |
| POST | `/api/catalog/venues/` | Create |
| PATCH | `/api/catalog/venues/{id}/` | Update (full create-shaped body) |
| DELETE | `/api/catalog/venues/{id}/` | Delete |

### List query

| Param | Default | Notes |
|---|---|---|
| `page` | `1` | |
| `page_size` | `100` | |
| `search` | — | Optional |

### Body (`buildVenueBody`)

```json
{
  "name": "string",
  "description": "string",
  "contact": "string",
  "website": "string",
  "social_links": { "instagram": "string" },
  "capacity": 0,
  "price_per_event": "0.00",
  "rooms": 0,
  "floors": 0,
  "parking_slots": { "two_wheeler": 0, "four_wheeler": 0 },
  "amenities": ["string"],
  "seating_arrangement": ["string"],
  "location_type": "OPD",
  "building_name": "string",
  "address_line1": "string",
  "address_line2": "string",
  "locality": "string",
  "city": "string",
  "state": "string",
  "postal_code": "string"
}
```

### Photos (shared catalog)

| Method | Path | Body |
|---|---|---|
| POST | `/api/catalog/photos/upload/` | multipart: `entity_type`, `object_id`, `image`, `is_primary` |
| PATCH | `/api/catalog/photos/{id}/set-primary/` | `{}` |
| DELETE | `/api/catalog/photos/{id}/` | |

`entity_type` examples: `venue`, `service`.

---

## 2. Services

**Files:** `src/api/catalog.js` · `src/pages/ServicesPage.jsx`  
**Route:** `/ops/services` · featureKey `services`

| Method | Path | Notes |
|---|---|---|
| GET | `/api/catalog/services/` | List |
| GET | `/api/catalog/services/dropdown/` | Compact list |
| POST | `/api/catalog/services/` | Create |
| PATCH | `/api/catalog/services/{id}/` | Update |
| DELETE | `/api/catalog/services/{id}/` | Delete |

### List query

| Param | Default | Notes |
|---|---|---|
| `page` | `1` | |
| `page_size` | `100` | |
| `search` | — | Optional |
| `venue` | — | Filter by venue id |

### Dropdown query

| Param | Notes |
|---|---|
| `service_type` | Optional |

### Body (`buildServiceBody`)

```json
{
  "name": "string",
  "service_type": "OPD",
  "description": "string",
  "address": "string",
  "city": "string",
  "contact": "string",
  "website": "string",
  "venue": ["venueId"],
  "tags": ["string"],
  "quick_info": { "duration_mins": 45 }
}
```

---

## 3. Locations

**Files:** `src/api/billingCatalog.js` · `src/pages/LocationsPage.jsx`  
**Route:** `/ops/locations` · featureKey `packages`

| Method | Path |
|---|---|
| GET | `/api/billing/locations/` |
| POST | `/api/billing/locations/` |
| GET | `/api/billing/locations/{id}/` |
| PATCH | `/api/billing/locations/{id}/` |
| PUT | `/api/billing/locations/{id}/` |
| DELETE | `/api/billing/locations/{id}/` |

### List query

| Param | Default |
|---|---|
| `page` | `1` |
| `page_size` | `100` |

### Body (`buildLocationBody`)

```json
{
  "name": "string",
  "phone": "string",
  "email": "string",
  "address": {
    "line1": "string",
    "line2": "string",
    "locality": "string",
    "city": "string",
    "state": "string",
    "pincode": "string"
  }
}
```

---

## 4. Packages

**Files:** `src/api/billingCatalog.js` · `src/pages/PackagesPage.jsx`  
**Route:** `/ops/packages` · featureKey `packages`

| Method | Path |
|---|---|
| GET | `/api/billing/packages/` |
| POST | `/api/billing/packages/` |
| GET | `/api/billing/packages/{id}/` |
| PATCH | `/api/billing/packages/{id}/` |
| PUT | `/api/billing/packages/{id}/` |
| DELETE | `/api/billing/packages/{id}/` |

### List query / filters

| Param | Notes |
|---|---|
| `page` | default `1` |
| `page_size` | default `100` |
| `package_type` | `IN_HOUSE` \| `CLIENT_SIDE` \| `OPD` |
| `period` | e.g. `MONTHLY` |

### Body (`buildPackageBody`)

```json
{
  "name": "string",
  "package_type": "IN_HOUSE",
  "period": "MONTHLY",
  "price": "0.00",
  "resource": "resourceId",
  "description": "string"
}
```

**Related:** resources dropdown `GET /api/catalog/resources/dropdown/` (+ list `GET /api/catalog/resources/?page&page_size&search`).

---

## 5. Document Manager (patient documents)

**Files:** `src/api/patientDocuments.js` · `src/pages/DocumentManagerPage.jsx` (+ docs modal on Patients)  
**Route:** `/ops/emr` · featureKey `emr`

| Method | Path | Content-Type |
|---|---|---|
| GET | `/api/billing/patient-documents/` | JSON |
| GET | `/api/billing/patient-documents/{id}/` | JSON |
| POST | `/api/billing/patient-documents/` | **multipart** |
| PATCH | `/api/billing/patient-documents/{id}/` | **multipart** |
| PUT | `/api/billing/patient-documents/{id}/` | **multipart** |
| DELETE | `/api/billing/patient-documents/{id}/` | |

### List query

| Param | Default | Notes |
|---|---|---|
| `page` | `1` | |
| `page_size` | `100` | |
| `patient` | — | Patient id |
| `search` | — | Optional |

### Multipart fields (`buildPatientDocumentFormData`)

| Field | Required on create |
|---|---|
| `patient` | yes |
| `name` | yes |
| `document_type` | yes |
| `files` | yes (one or more; same key repeated) |

---

## 6. Analytics (sub-tabs)

**Nav group:** `/ops/analytics/*` · featureKey `analytics`

### 6.1 Attendance Analysis

**Files:** `src/api/attendanceAnalytics.js` · `src/pages/AttendanceMasterPage.jsx`  
**Route:** `/ops/analytics/attendance-master`

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/analytics/attendance/` | Day-wise attendance matrix |
| GET | `/api/analytics/salary/` | Salary / payout analysis (merged in UI) |

#### Shared query

| Param | Notes |
|---|---|
| `month` / `months` | e.g. `Nov'2026` |
| `year` | number |
| `start_date` / `end_date` | month bounds `YYYY-MM-DD` |
| `user_id` | optional |
| `is_active` | `true` \| `false` (server filter) |
| `page` | default `1` |
| `page_size` | `20` \| `40` \| `60` \| walk all (client “all” pages at 100) |
| `period` | salary only; default `monthly` |

#### UI filters / sort (client)

- Status: `ALL` \| `ACTIVE` \| `TERMINATED` (maps to `is_active` + local enforce)
- Page size: `20`, `40`, `60`, `all`
- Sort (client-side after merge): `name`, `-name`, `empId`, `-empId`, `present`, `-present`, `absent`, `-absent`, `baseSalary`, `-baseSalary`, `salary`, `-salary`, `paid`, `-paid`, `balance`, `-balance`

### 6.2 Payment Master

**Files:** `src/api/paymentMaster.js` · `src/pages/PaymentMasterPage.jsx`  
**Route:** `/ops/analytics/payment-master`

| Method | Path | Query |
|---|---|---|
| GET | `/api/analytics/payment-master/month-wise-performance/` | `year`, `year_type` (`CY` \| `FY`) |
| GET | `/api/analytics/payment-master/daily-collection/` | `year`, `month`, `date` (`YYYY-MM-01`) |
| GET | `/api/analytics/payment-master/payment-mode-analytics/` | `year`, `year_type`, and/or `month`, or `start_date`/`end_date` |

Response shapes: month-wise `{ rows, summary }`; daily `{ daily_collection: { "Mon-YYYY": { "01": amount } } }`.

### 6.3 Reminders / Unmapped Payments

Routes exist under analytics nav; treat as placeholders / product-specific unless wired in your target app.

---

## 7. Manage Staff

### 7.1 Employee Master

**Files:** `src/api/employees.js` · `src/pages/EmployeesPage.jsx`  
**Route:** `/ops/staff/employees` · featureKey `employees`

| Method | Path |
|---|---|
| GET | `/api/auth/employees/` |
| GET | `/api/auth/employees/{id}/` |
| POST | `/api/auth/employees/` |
| PATCH | `/api/auth/employees/{id}/` |
| PUT | `/api/auth/employees/{id}/` |
| DELETE | `/api/auth/employees/{id}/` |
| POST | `/api/auth/employees/{id}/terminate/` |
| POST | `/api/auth/employees/{id}/termination-revoke/` |
| POST | `/api/auth/employees-bulk-upload/` | multipart field `file` |

#### List query / filters / sort

| Param | UI / notes |
|---|---|
| `page` | pager |
| `page_size` | default UI `20` (API helper default `100`) |
| `q` / `search` | same search string |
| `is_active` | `'true'` \| `'false'` from Active / Inactive |
| `category` | profile category |
| `ordering` | see below |

**Ordering options (sent as `ordering`):**

- `last_name`, `-last_name`
- `first_name`, `-first_name`
- `email`, `-email`
- `date_joined`, `-date_joined`
- `employee_profile__employee_id`, `-employee_profile__employee_id`

#### Create body (high level)

```json
{
  "email": "",
  "password": "",
  "confirm_password": "",
  "first_name": "",
  "middle_name": "",
  "last_name": "",
  "mobile_number": "",
  "alternate_phone_number": "",
  "age": null,
  "gender": "M",
  "city": "",
  "address_line1": "",
  "address_line2": "",
  "permanent_address": "",
  "current_address": "",
  "emergency_contact_name": "",
  "emergency_contact_number": "",
  "date_joined": null,
  "is_active": true,
  "status": "ACTIVE",
  "role": "STAFF",
  "employee_profile": {
    "employee_id": "",
    "category": "",
    "designation": "",
    "grade": null,
    "cost_center": null,
    "department": "",
    "shift": "",
    "rehired_status": "NO",
    "last_working_day": null,
    "target_percent": null,
    "qc_required": false,
    "pf_applicable": false,
    "esi_applicable": false,
    "skills": [{ "service": "", "skill": "", "priority": "" }]
  }
}
```

#### Terminate body

```json
{
  "termination_type": "VOLUNTARY",
  "reason": "string",
  "last_working_day": "YYYY-MM-DD"
}
```

`termination_type`: `VOLUNTARY` \| `INVOLUNTARY` \| `RETIREMENT` \| `OTHER`.

#### Revoke body

```json
{ "rehired": true }
```

---

### 7.2 Attendance

**Files:** `src/api/attendance.js` · `src/pages/AttendancePage.jsx`  
**Route:** `/ops/staff/attendance` · featureKey `attendance`

| Method | Path |
|---|---|
| GET/POST | `/api/payroll/attendance-status/` |
| GET/PATCH/DELETE | `/api/payroll/attendance-status/{id}/` |
| GET | `/api/payroll/attendance/` |
| POST | `/api/payroll/attendance/` | upsert mark |

#### Attendance list query

| Param | Notes |
|---|---|
| `user_id` / `user` | employee id |
| `date` | single day |
| `date_from` / `date_to` | range |
| `start_date` / `end_date` | aliases |
| `year` / `month` | month view |
| `page` / `page_size` | default page_size `100` |

#### Upsert body

```json
{
  "user": "employeeId",
  "date": "YYYY-MM-DD",
  "status": "statusId",
  "duration": "08:00:00",
  "reason": "Attendance marked"
}
```

#### Status create body

```json
{ "code": "P", "label": "Present", "is_active": true }
```

Employee picker on this page reuses `GET /api/auth/employees/` with `search`, `is_active`, `ordering`, `page_size`.

---

### 7.3 Payroll

**Files:** `src/api/payroll.js` · `src/pages/PayrollPage.jsx`  
**Route:** `/ops/staff/payroll` · featureKey `payroll`

| Method | Path |
|---|---|
| GET | `/api/payroll/employee-payroll/` |
| GET | `/api/payroll/employee-payroll/{tenantUserId}/` |
| GET/POST | `/api/payroll/salary-structures/` |
| PATCH/DELETE | `/api/payroll/salary-structures/{id}/` |
| GET | `/api/payroll/reports/` |
| GET | `/api/payroll/reports/{userId}/` |
| POST | `/api/payroll/reports/refresh/` |
| POST | `/api/payroll/reports/{id}/finalize/` |
| GET/POST | `/api/payroll/salary-transactions/` |
| GET | `/api/payroll/salary-transactions/{id}/` |

#### Employee payroll list query

| Param | Notes |
|---|---|
| `page` / `page_size` | UI default `20` |
| `search` / `q` | |
| `ordering` | e.g. `first_name` |
| `is_active` | boolean |
| `category` | |

UI also re-filters Active/Inactive locally if API ignores `is_active`.

#### Reports query

| Param | Notes |
|---|---|
| `user_id` | |
| `start_date` / `end_date` | |
| `is_finalized` | |

#### Refresh body

```json
{ "user_id": 123 }
```

#### Salary transactions list

`GET /api/payroll/salary-transactions/?user=<id>`

---

### 7.4 Staff Payouts

**Route:** `/ops/staff/payouts` · featureKey `staff_payouts`  
Uses payroll / analytics salary flows (see Payroll + Attendance Analysis salary endpoints).

---

### 7.5 Staff for hire

**Files:** `src/api/staffForHire.js` · `src/pages/StaffForHirePage.jsx`  
**Route:** `/ops/staff/for-hire` · featureKey `staff_for_hire`

| Method | Path |
|---|---|
| GET | `/api/staff-for-hire/` |
| GET | `/api/staff-for-hire/{id}/` |
| POST | `/api/staff-for-hire/` |
| PATCH | `/api/staff-for-hire/{id}/` |
| DELETE | `/api/staff-for-hire/{id}/` |

#### List query

| Param | Default |
|---|---|
| `page` | `1` |
| `page_size` | `20` |
| `search` | — |
| `available_for` | — |
| `ordering` | `-created_at` |

#### Body

```json
{
  "staff_name": "",
  "email": "",
  "mobile_number": "",
  "vendor_name": "",
  "available_from": "",
  "available_for": ["string"],
  "language": ["string"],
  "skill": ["string"],
  "price": "0.00",
  "is_active": true,
  "is_available": true
}
```

Availability-only PATCH may send `{ "is_available": true }`.

---

## 8. Manage Customer

### 8.1 Customer Master (Patients)

**Files:** `src/api/patients.js` · `src/pages/PatientsPage.jsx`  
**Route:** `/ops/customers` · featureKey `patients`

> UI title is “Customer Master”; API is **billing patients**.

| Method | Path |
|---|---|
| GET | `/api/billing/patients/` |
| GET | `/api/billing/patients/patient_dropdown/` |
| GET | `/api/billing/patients/{id}/` |
| POST | `/api/billing/patients/` |
| PATCH | `/api/billing/patients/{id}/` |
| DELETE | `/api/billing/patients/{id}/` | soft delete |
| PATCH | `/api/billing/patients/{id}/active-status/` | `{ "is_active": true }` |

#### List query / filters / sort

| Param | Notes |
|---|---|
| `page` / `page_size` | helper default page_size `100` |
| `search` | |
| `status` / `is_active` | `'true'` \| `'false'` |
| `is_deleted` | boolean |
| `gender` | lowercased |
| `is_probono` | boolean |
| `ordering` | sent from UI `sortBy` |

**UI sort values (also applied client-side after fetch):**  
`-registration_date`, `registration_date`, `first_name`, `-first_name`, `age`, `-age`, `patient_id`, `-patient_id`, `updated_at`, `-updated_at`, plus field sorts.

**Extra client filters (after fetch):** blood group, registration fees paid.

#### Create/update body (keys)

`first_name`, `last_name`, `full_name`, `email`, `phone`, `address`, `age`, `emergency_contact`, `emergency_phone`, `emergency_contact_2`, `emergency_phone_2`, `medical_conditions`, `allergies`, `present_health_condition`, `gender`, `blood_group`, `preferred_language`, `education_qualifications`, `earlier_occupation`, `year_of_retirement`, `affiliate`, `source`, `referred_by`, `is_probono`, `is_registration_fees_paid`.

Patient documents from this page use §5 endpoints with `patient=<id>`.

### 8.2 Legacy customers API (optional)

**File:** `src/api/customers.js` — `/api/customers/` with `page`, `page_size`, `search`, `ordering` (default `first_name`).  
Customer Master screen uses **patients**, not this module.

### 8.3 Booking / Customer Lobby

**Routes:** `/ops/bookings`, `/ops/customer-lobby`  
Feature keys `bookings`, `customer_lobby`. Wire to your booking APIs separately (platform bookings live under `/api/platform/bookings/` in this admin for platform ops).

---

## 9. Quick map — UI → API file

| Sidebar | Route | API module |
|---|---|---|
| Venues | `/ops/venues` | `catalog.js` |
| Services | `/ops/services` | `catalog.js` |
| Locations | `/ops/locations` | `billingCatalog.js` |
| Packages | `/ops/packages` | `billingCatalog.js` |
| Document Manager | `/ops/emr` | `patientDocuments.js` |
| Attendance Analysis | `/ops/analytics/attendance-master` | `attendanceAnalytics.js` |
| Payment Master | `/ops/analytics/payment-master` | `paymentMaster.js` |
| Employee Master | `/ops/staff/employees` | `employees.js` |
| Attendance | `/ops/staff/attendance` | `attendance.js` (+ employees list) |
| Payroll | `/ops/staff/payroll` | `payroll.js` |
| Staff for hire | `/ops/staff/for-hire` | `staffForHire.js` |
| Customer Master | `/ops/customers` | `patients.js` |

---

## 10. Porting checklist

1. Copy axios pattern: base URL + Bearer + `X-Tenant` for tenant APIs.
2. Reuse query param names above (`page`, `page_size`, `search`, `ordering`, `is_active`, …).
3. Prefer JSON bodies except: patient documents, catalog photos, employee bulk upload (multipart).
4. Normalize list responses with an `asList` helper (`results` / array / nested `data`).
5. Cap page size at 100; implement “all” by walking `next` pages when needed.
)
