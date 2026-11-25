import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type CartRow = {
  id: string
  quantity: number
  variant: {
    id: string
    product_id: string
    sku: string | null
    variant_name: string | null
    size_label: string | null
    price: number
    compare_at_price: number | null
    is_default: boolean
    stock_quantity: number
    is_active: boolean
    product: { name: string; is_active: boolean } | null
  } | null
}

function getBundleDiscount(items: Array<{
  productName: string
  quantity: number
  isDefault: boolean
  unitPrice: number
}>): number {
  const products = {
    sunscreen: { quantity: 0, unitPrice: 0 },
    moisturizer: { quantity: 0, unitPrice: 0 },
    pigmentation: { quantity: 0, unitPrice: 0 },
  }
  for (const item of items) {
    if (!item.isDefault) continue
    const name = item.productName.toLowerCase().replace(/[^a-z0-9]/g, '')
    let product: keyof typeof products | null = null
    if (name.includes('aurashield') && name.includes('sun')) {
      product = 'sunscreen'
    } else if (name.includes('ceraaura')) {
      product = 'moisturizer'
    } else if (
      name.includes('melaaura') ||
      (name.includes('mela') && name.includes('pigmentation'))
    ) {
      product = 'pigmentation'
    }
    if (product) {
      products[product].quantity += item.quantity
      products[product].unitPrice = item.unitPrice
    }
  }
  const threeProductBundles = Math.min(
    products.sunscreen.quantity,
    products.moisturizer.quantity,
    products.pigmentation.quantity,
  )
  const twoProductBundles = Math.min(
    products.sunscreen.quantity - threeProductBundles,
    products.moisturizer.quantity - threeProductBundles,
  )
  const threeProductSavings = Math.max(
    0,
    products.sunscreen.unitPrice +
      products.moisturizer.unitPrice +
      products.pigmentation.unitPrice -
      1199,
  )
  const twoProductSavings = Math.max(
    0,
    products.sunscreen.unitPrice + products.moisturizer.unitPrice - 849,
  )
  return threeProductBundles * threeProductSavings + twoProductBundles * twoProductSavings
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing server configuration: ${name}`)
  return value
}

function razorpayKeyId(): string {
  const keyId = requiredEnv('RAZORPAY_KEY_ID')
  if (!keyId.startsWith('rzp_test_') && !keyId.startsWith('rzp_live_')) {
    throw new Error('Razorpay key must start with rzp_test_ or rzp_live_.')
  }
  return keyId
}

function razorpayAuthorization() {
  const credentials = `${razorpayKeyId()}:${requiredEnv('RAZORPAY_KEY_SECRET')}`
  return `Basic ${btoa(credentials)}`
}

function positiveNumber(name: string): number | null {
  const raw = Deno.env.get(name)?.trim()
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

const SHIPROCKET_API = 'https://apiv2.shiprocket.in/v1/external'

function shiprocketConfiguration() {
  const names = [
    'SHIPROCKET_EMAIL',
    'SHIPROCKET_PASSWORD',
    'SHIPROCKET_PICKUP_LOCATION',
    'SHIPROCKET_PICKUP_PINCODE',
  ]
  const missing = names.filter((name) => !Deno.env.get(name)?.trim())
  const weight = positiveNumber('SHIPROCKET_PARCEL_WEIGHT_KG')
  const length = positiveNumber('SHIPROCKET_PARCEL_LENGTH_CM')
  const breadth = positiveNumber('SHIPROCKET_PARCEL_WIDTH_CM')
  const height = positiveNumber('SHIPROCKET_PARCEL_HEIGHT_CM')
  if (!/^\d{6}$/.test(Deno.env.get('SHIPROCKET_PICKUP_PINCODE')?.trim() || '')) {
    missing.push('SHIPROCKET_PICKUP_PINCODE')
  }
  if (weight === null) missing.push('SHIPROCKET_PARCEL_WEIGHT_KG')
  if (length === null) missing.push('SHIPROCKET_PARCEL_LENGTH_CM')
  if (breadth === null) missing.push('SHIPROCKET_PARCEL_WIDTH_CM')
  if (height === null) missing.push('SHIPROCKET_PARCEL_HEIGHT_CM')
  return { missing: [...new Set(missing)], weight, length, breadth, height }
}

async function getShiprocketToken(): Promise<string> {
  const response = await fetch(`${SHIPROCKET_API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: requiredEnv('SHIPROCKET_EMAIL'),
      password: requiredEnv('SHIPROCKET_PASSWORD'),
    }),
  })
  const result = await response.json() as Record<string, unknown>
  if (!response.ok || typeof result.token !== 'string') {
    console.error(`Shiprocket authentication failed (HTTP ${response.status}).`)
    throw new Error('Shiprocket authentication failed. Check the API user credentials.')
  }
  return result.token
}

function shiprocketMessage(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(shiprocketMessage).filter(Boolean).join(', ')
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map(shiprocketMessage)
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

async function shiprocketRequest(
  token: string,
  path: string,
  method = 'GET',
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${SHIPROCKET_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const responseText = await response.text()
  let result: Record<string, unknown>
  try {
    result = JSON.parse(responseText) as Record<string, unknown>
  } catch {
    result = { message: 'Shiprocket returned an unreadable response.' }
  }
  if (!response.ok) {
    console.error(`Shiprocket API request failed (HTTP ${response.status}, ${path}).`)
    const message = typeof result.message === 'string'
      ? result.message
      : shiprocketMessage(result.errors) || 'Shiprocket request failed.'
    throw new Error(message)
  }
  return result
}

async function getShiprocketShippingFee(
  deliveryPostcode: string,
  isCod: boolean,
): Promise<number> {
  const configuration = shiprocketConfiguration()
  if (configuration.missing.length) {
    throw new Error('Shiprocket shipping is not fully configured.')
  }

  const token = await getShiprocketToken()
  const query = new URLSearchParams({
    pickup_postcode: Deno.env.get('SHIPROCKET_PICKUP_PINCODE')!.trim(),
    delivery_postcode: deliveryPostcode,
    weight: String(configuration.weight),
    cod: isCod ? '1' : '0',
  })
  const response = await shiprocketRequest(
    token,
    `/courier/serviceability/?${query.toString()}`,
  )
  const data = response.data as Record<string, unknown> | undefined
  const couriers = Array.isArray(data?.available_courier_companies)
    ? data.available_courier_companies as Array<Record<string, unknown>>
    : []
  const rates = couriers
    .map((courier) => Number(courier.freight_charge ?? courier.rate))
    .filter((rate) => Number.isFinite(rate) && rate >= 0)
    .sort((a, b) => a - b)
  if (!rates.length) {
    throw new Error('Shiprocket has no courier available for this delivery PIN code.')
  }
  return Math.ceil(rates[0])
}

async function quoteShipping(request: Request, body: Record<string, unknown>) {
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in to calculate delivery.' }, 401)
  }
  const authClient = createClient(
    requiredEnv('SUPABASE_URL'),
    requiredEnv('SUPABASE_ANON_KEY'),
    {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const { data: { user }, error } = await authClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (error || !user) return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)

  const pincode = typeof body.pincode === 'string' ? body.pincode.trim() : ''
  if (!/^\d{6}$/.test(pincode)) {
    return jsonResponse({ error: 'Enter a valid 6-digit delivery PIN code.' }, 400)
  }
  try {
    const fee = await getShiprocketShippingFee(
      pincode,
      body.paymentMethod === 'cod',
    )
    return jsonResponse({ fee })
  } catch (error) {
    console.error('Could not quote Shiprocket shipping:', error)
    return jsonResponse({
      error: 'Delivery could not be calculated for this PIN code. Please check the PIN and try again.',
    }, 502)
  }
}

function mapShiprocketStatus(status: unknown): string {
  const normalized = String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')

  if (/delivered|proof of delivery/.test(normalized)) return 'delivered'
  if (/rto|return to origin/.test(normalized)) return 'rto'
  if (/cancelled|canceled/.test(normalized)) return 'cancelled'
  if (/out for delivery|ofd/.test(normalized)) return 'out_for_delivery'
  if (/picked up|collected by courier|handed to courier/.test(normalized)) return 'picked_up'
  if (/in transit|shipped|dispatched|arrived|departed|reached/.test(normalized)) return 'in_transit'
  if (/pickup|ready for dispatch|packed/.test(normalized)) return 'pickup_scheduled'
  return 'booked'
}

function parseShiprocketDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const iso = Date.parse(value)
  if (Number.isFinite(iso)) return new Date(iso).toISOString()
  const parts = value.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/)
  if (!parts) return null
  const date = new Date(Number(parts[3]), Number(parts[2]) - 1, Number(parts[1]))
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

async function bookShiprocketShipment(
  admin: ReturnType<typeof createClient>,
  shipmentId: string,
  order: {
    order_number: string
    total_amount: number
    shipping_fee: number
    shipping_address_snapshot: Record<string, unknown> | null
    customer_name: string
    customer_email: string
    customer_phone: string
  },
  items: Array<{
    product_name: string
    variant_name: string | null
    sku: string | null
    quantity: number
    unit_price: number
    variant_id?: string
  }>,
  isCod = false,
): Promise<boolean> {
  const configuration = shiprocketConfiguration()
  if (configuration.missing.length) {
    const { error } = await admin
      .from('shipments')
      .update({
        response_payload: {
          booking_status: 'pending_configuration',
          missing_configuration: configuration.missing,
        },
      })
      .eq('id', shipmentId)
    if (error) console.error('Could not update pending Shiprocket shipment configuration status.')
    return true
  }

  const address = order.shipping_address_snapshot
  if (!address) {
    console.error('Cannot create Shiprocket shipment without the order shipping address.')
    return true
  }

  const [firstName, ...lastNameParts] = order.customer_name.trim().split(/\s+/)
  const addressLine2 = [address.address_line2, address.landmark].filter(Boolean).join(', ')
  const requestPayload = {
    order_id: order.order_number,
    order_date: new Date().toISOString().replace('T', ' ').slice(0, 16),
    pickup_location: Deno.env.get('SHIPROCKET_PICKUP_LOCATION')!.trim(),
    comment: 'derma aura skincare order',
    billing_customer_name: firstName || order.customer_name,
    billing_last_name: lastNameParts.join(' '),
    billing_address: address.address_line1,
    billing_address_2: addressLine2,
    billing_city: address.city,
    billing_pincode: address.pincode,
    billing_state: address.state,
    billing_country: address.country || 'India',
    billing_email: order.customer_email,
    billing_phone: order.customer_phone,
    shipping_is_billing: true,
    order_items: items.map((item) => ({
      name: item.variant_name ? `${item.product_name} - ${item.variant_name}` : item.product_name,
      sku: item.sku || item.variant_id || item.product_name,
      units: item.quantity,
      selling_price: Number(item.unit_price),
      discount: 0,
      tax: 0,
      hsn: '',
    })),
    payment_method: isCod ? 'COD' : 'Prepaid',
    shipping_charges: Number(order.shipping_fee),
    giftwrap_charges: 0,
    transaction_charges: 0,
    total_discount: Math.max(
      0,
      items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0) -
        (Number(order.total_amount) - Number(order.shipping_fee)),
    ),
    sub_total: items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0),
    length: configuration.length,
    breadth: configuration.breadth,
    height: configuration.height,
    weight: configuration.weight,
  }

  let shiprocketOrderId: number | null = null
  let shipmentIdFromProvider: number | null = null
  try {
    const token = await getShiprocketToken()
    const created = await shiprocketRequest(token, '/orders/create/adhoc', 'POST', requestPayload)
    shipmentIdFromProvider = Number(created.shipment_id)
    shiprocketOrderId = Number(created.order_id)
    if (!Number.isFinite(shipmentIdFromProvider) || shipmentIdFromProvider <= 0) {
      throw new Error(shiprocketMessage(created.message) || 'Shiprocket did not return a shipment ID.')
    }

    const serviceabilityQuery = new URLSearchParams({
      pickup_postcode: Deno.env.get('SHIPROCKET_PICKUP_PINCODE')!.trim(),
      delivery_postcode: String(address.pincode || ''),
      weight: String(configuration.weight),
      cod: isCod ? '1' : '0',
    })
    const serviceability = await shiprocketRequest(
      token,
      `/courier/serviceability/?${serviceabilityQuery.toString()}`,
    )
    const data = serviceability.data as Record<string, unknown> | undefined
    const couriers = Array.isArray(data?.available_courier_companies)
      ? data.available_courier_companies as Array<Record<string, unknown>>
      : []
    const courier = couriers
      .filter((option) => Number.isFinite(Number(option.courier_company_id)))
      .sort((a, b) => Number(a.freight_charge ?? Number.MAX_VALUE) - Number(b.freight_charge ?? Number.MAX_VALUE))[0]
    if (!courier) {
      throw new Error('Shiprocket has no courier available for this pickup and delivery PIN code.')
    }

    const assigned = await shiprocketRequest(token, '/courier/assign/awb', 'POST', {
      shipment_id: shipmentIdFromProvider,
      courier_id: Number(courier.courier_company_id),
    })
    const assignedData = assigned.response as Record<string, unknown> | undefined
    const awbCode = typeof assignedData?.data === 'object' && assignedData.data
      ? (assignedData.data as Record<string, unknown>).awb_code
      : assigned.awb_code
    if (typeof awbCode !== 'string' || !awbCode.trim()) {
      throw new Error(shiprocketMessage(assigned.message) || 'Shiprocket did not assign an AWB number.')
    }

    let pickupPending = false
    let pickupMessage = ''
    try {
      await shiprocketRequest(token, '/courier/generate/pickup', 'POST', {
        shipment_id: [shipmentIdFromProvider],
      })
    } catch (error) {
      pickupPending = true
      pickupMessage = error instanceof Error ? error.message : 'Pickup could not be scheduled.'
      console.error('Shiprocket assigned an AWB but pickup scheduling failed.')
    }

    const courierName = typeof courier.courier_name === 'string' ? courier.courier_name : 'Shiprocket courier'
    const responsePayload = {
      booking_status: 'booked',
      shiprocket_order_id: Number.isFinite(shiprocketOrderId) ? shiprocketOrderId : null,
      shiprocket_shipment_id: shipmentIdFromProvider,
      courier_name: courierName,
      pickup_status: pickupPending ? 'pending' : 'scheduled',
      ...(pickupMessage ? { pickup_message: pickupMessage } : {}),
    }
    const { error } = await admin
      .from('shipments')
      .update({
        status: 'booked',
        consignment_number: String(shipmentIdFromProvider),
        awb_number: awbCode.trim(),
        courier_service: courierName,
        booked_at: new Date().toISOString(),
        request_payload: requestPayload,
        response_payload: responsePayload,
      })
      .eq('id', shipmentId)
    if (error) console.error('Could not save successful Shiprocket booking to the shipment record.')
    return pickupPending || !!error
  } catch (error) {
    console.error('Shiprocket shipment booking request failed:', error)
    const { error: updateError } = await admin
      .from('shipments')
      .update({
        status: 'exception',
        request_payload: requestPayload,
        response_payload: {
          booking_status: 'failed',
          shiprocket_order_id: Number.isFinite(shiprocketOrderId) ? shiprocketOrderId : null,
          shiprocket_shipment_id: Number.isFinite(shipmentIdFromProvider) ? shipmentIdFromProvider : null,
          error: error instanceof Error ? error.message : 'Shiprocket booking failed.',
        },
      })
      .eq('id', shipmentId)
    if (updateError) console.error('Could not save Shiprocket request failure to the shipment record.')
    return true
  }
}

async function retryShiprocketPickup(
  admin: ReturnType<typeof createClient>,
  shipmentId: string,
  shiprocketShipmentId: number,
): Promise<boolean> {
  const { data: shipment } = await admin
    .from('shipments')
    .select('response_payload')
    .eq('id', shipmentId)
    .maybeSingle()
  const existingPayload = shipment?.response_payload &&
    typeof shipment.response_payload === 'object'
    ? shipment.response_payload
    : {}
  try {
    const token = await getShiprocketToken()
    await shiprocketRequest(token, '/courier/generate/pickup', 'POST', {
      shipment_id: [shiprocketShipmentId],
    })
    await admin
      .from('shipments')
      .update({
        status: 'pickup_scheduled',
        response_payload: {
          ...existingPayload,
          booking_status: 'booked',
          shiprocket_shipment_id: shiprocketShipmentId,
          pickup_status: 'scheduled',
        },
      })
      .eq('id', shipmentId)
    return false
  } catch (error) {
    await admin
      .from('shipments')
      .update({
        response_payload: {
          ...existingPayload,
          booking_status: 'booked',
          shiprocket_shipment_id: shiprocketShipmentId,
          pickup_status: 'pending',
          pickup_message: error instanceof Error ? error.message : 'Pickup could not be scheduled.',
        },
      })
      .eq('id', shipmentId)
    return true
  }
}

async function createOrder(
  request: Request,
  body: Record<string, unknown>,
  paymentMethod: 'razorpay' | 'cod',
) {
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in to continue to checkout.' }, 401)
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL')
  const anonKey = requiredEnv('SUPABASE_ANON_KEY')
  const admin = createClient(
    supabaseUrl,
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !user) return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)

  const cartId = typeof body.cartId === 'string' ? body.cartId : ''
  if (!cartId) return jsonResponse({ error: 'Your bag could not be found.' }, 400)

  const rawAddress = body.shippingAddress
  if (!rawAddress || typeof rawAddress !== 'object') {
    return jsonResponse({ error: 'A delivery address is required.' }, 400)
  }
  const addressFields = rawAddress as Record<string, unknown>
  const shippingAddress = {
    recipient_name: typeof addressFields.recipientName === 'string'
      ? addressFields.recipientName.trim()
      : '',
    phone: typeof addressFields.phone === 'string'
      ? addressFields.phone.trim()
      : '',
    address_line1: typeof addressFields.addressLine1 === 'string'
      ? addressFields.addressLine1.trim()
      : '',
    address_line2: typeof addressFields.addressLine2 === 'string'
      ? addressFields.addressLine2.trim()
      : '',
    landmark: typeof addressFields.landmark === 'string'
      ? addressFields.landmark.trim()
      : '',
    city: typeof addressFields.city === 'string' ? addressFields.city.trim() : '',
    state: typeof addressFields.state === 'string' ? addressFields.state.trim() : '',
    pincode: typeof addressFields.pincode === 'string'
      ? addressFields.pincode.trim()
      : '',
    country: 'India',
  }
  const phoneDigits = shippingAddress.phone.replace(/\D/g, '')
  if (
    !shippingAddress.recipient_name ||
    !shippingAddress.address_line1 ||
    !shippingAddress.city ||
    !shippingAddress.state ||
    !/^\d{6}$/.test(shippingAddress.pincode) ||
    phoneDigits.length < 10 ||
    phoneDigits.length > 15
  ) {
    return jsonResponse({ error: 'Enter a valid delivery name, address, phone number, city, state, and 6-digit PIN code.' }, 400)
  }

  const { data: cart, error: cartError } = await admin
    .from('carts')
    .select('id, user_id, status')
    .eq('id', cartId)
    .maybeSingle()
  if (cartError) throw cartError
  if (!cart || cart.status !== 'active') {
    return jsonResponse({ error: 'This bag is no longer active. Refresh and try again.' }, 400)
  }
  if (cart.user_id && cart.user_id !== user.id) {
    return jsonResponse({ error: 'This bag belongs to a different account.' }, 403)
  }
  if (!cart.user_id) {
    const { data: claimed, error } = await admin
      .from('carts')
      .update({ user_id: user.id })
      .eq('id', cartId)
      .is('user_id', null)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!claimed) return jsonResponse({ error: 'Could not associate your bag with your account.' }, 409)
  }

  const { data: cartRows, error: itemsError } = await admin
    .from('cart_items')
    .select(`
      id,
      quantity,
      variant:product_variants!inner (
        id,
        product_id,
        sku,
        variant_name,
        size_label,
        price,
        compare_at_price,
        is_default,
        stock_quantity,
        is_active,
        product:products!inner (name, is_active)
      )
    `)
    .eq('cart_id', cartId)
  if (itemsError) throw itemsError
  const items = (cartRows ?? []) as unknown as CartRow[]
  if (!items.length) return jsonResponse({ error: 'Your bag is empty.' }, 400)

  for (const item of items) {
    const variant = item.variant
    if (
      !variant ||
      !variant.is_active ||
      !variant.product?.is_active ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > variant.stock_quantity
    ) {
      return jsonResponse({ error: 'A bag item is unavailable or has insufficient stock. Refresh your bag and try again.' }, 409)
    }
  }

  const subtotal = items.reduce(
    (sum, item) => sum + Number(item.variant!.price) * item.quantity,
    0,
  )
  const bundleDiscount = Math.min(
    getBundleDiscount(
      items.map((item) => ({
        productName: item.variant!.product!.name,
        quantity: item.quantity,
        isDefault: item.variant!.is_default,
        unitPrice: Number(item.variant!.price),
      })),
    ),
    subtotal,
  )
  let couponId: string | null = null
  let couponDiscountAmount = 0
  const couponCode = typeof body.couponCode === 'string' ? body.couponCode.trim().toUpperCase() : ''
  if (couponCode) {
    const now = new Date().toISOString()
    const { data: coupon, error } = await admin
      .from('coupons')
      .select('*')
      .eq('code', couponCode)
      .eq('is_active', true)
      .maybeSingle()
    if (error) throw error
    if (
      !coupon ||
      (coupon.starts_at && coupon.starts_at > now) ||
      (coupon.expires_at && coupon.expires_at < now) ||
      subtotal < Number(coupon.minimum_order_value || 0)
    ) {
      return jsonResponse({ error: 'The applied coupon is no longer valid. Remove it and try again.' }, 409)
    }
    if (coupon.usage_limit != null) {
      const { count, error: usageError } = await admin
        .from('coupon_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('coupon_id', coupon.id)
      if (usageError) throw usageError
      if ((count ?? 0) >= Number(coupon.usage_limit)) {
        return jsonResponse({ error: 'This coupon has reached its redemption limit.' }, 409)
      }
    }
    if (coupon.per_user_limit != null) {
      const { count, error: userUsageError } = await admin
        .from('coupon_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('coupon_id', coupon.id)
        .eq('user_id', user.id)
      if (userUsageError) throw userUsageError
      if ((count ?? 0) >= Number(coupon.per_user_limit)) {
        return jsonResponse({ error: 'You have already used this coupon the maximum number of times.' }, 409)
      }
    }
    couponId = coupon.id
    couponDiscountAmount = coupon.discount_type.includes('percent')
      ? subtotal * Number(coupon.discount_value) / 100
      : Number(coupon.discount_value)
    if (coupon.maximum_discount != null) {
      couponDiscountAmount = Math.min(couponDiscountAmount, Number(coupon.maximum_discount))
    }
    couponDiscountAmount = Math.min(
      subtotal - bundleDiscount,
      Math.round(couponDiscountAmount),
    )
  }

  const discountAmount = bundleDiscount + couponDiscountAmount
  let shippingFee = 0
  if (subtotal - bundleDiscount < 350) {
    try {
      shippingFee = await getShiprocketShippingFee(
        shippingAddress.pincode,
        paymentMethod === 'cod',
      )
    } catch (error) {
      console.error('Could not calculate Shiprocket shipping for checkout:', error)
      return jsonResponse({
        error: 'Delivery could not be calculated for this PIN code. Please check the PIN and try again.',
      }, 502)
    }
  }
  const totalAmount = subtotal + shippingFee - discountAmount
  const amountInPaise = Math.round(totalAmount * 100)
  if (
    !Number.isSafeInteger(amountInPaise) ||
    amountInPaise < 100
  ) {
    return jsonResponse({ error: 'The order total is invalid.' }, 400)
  }

  let razorpayOrder: { id: string } | null = null
  if (paymentMethod === 'razorpay') {
    const razorpayResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: razorpayAuthorization(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: 'INR',
        receipt: `derma_aura_${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`,
        notes: { user_id: user.id },
      }),
    })
    if (!razorpayResponse.ok) {
      console.error('Razorpay order creation failed:', await razorpayResponse.text())
      return jsonResponse({ error: 'Razorpay could not start the payment. Please try again.' }, 500)
    }
    razorpayOrder = await razorpayResponse.json()
  }

  const { data: savedAddress, error: addressError } = await admin
    .from('addresses')
    .insert({
      user_id: user.id,
      ...shippingAddress,
      address_type: 'other',
      is_default: false,
    })
    .select('id')
    .single()
  if (addressError) throw addressError

  const { data: order, error: orderError } = await admin
    .from('orders')
    .insert({
      order_number: `DERMA-AURA-${crypto.randomUUID().toUpperCase()}`,
      user_id: user.id,
      customer_email: user.email ?? '',
      customer_name: shippingAddress.recipient_name,
      customer_phone: shippingAddress.phone,
      status: paymentMethod === 'cod' ? 'confirmed' : 'pending_payment',
      payment_status: 'pending',
      currency: 'INR',
      subtotal,
      discount_amount: discountAmount,
      shipping_fee: shippingFee,
      tax_amount: 0,
      total_amount: totalAmount,
      coupon_id: couponId,
      shipping_address_id: savedAddress.id,
      shipping_address_snapshot: shippingAddress,
    })
    .select('id, order_number')
    .single()
  if (orderError) throw orderError

  const { error: orderItemsError } = await admin.from('order_items').insert(
    items.map((item) => ({
      order_id: order.id,
      product_id: item.variant!.product_id,
      variant_id: item.variant!.id,
      product_name: item.variant!.product!.name,
      variant_name: item.variant!.variant_name,
      sku: item.variant!.sku,
      size_label: item.variant!.size_label,
      unit_price: Number(item.variant!.price),
      compare_at_price: item.variant!.compare_at_price,
      quantity: item.quantity,
      line_total: Number(item.variant!.price) * item.quantity,
    })),
  )
  if (orderItemsError) {
    await admin.from('orders').update({ status: 'cancelled' }).eq('id', order.id)
    throw orderItemsError
  }

  const { error: paymentError } = await admin.from('payments').insert({
    order_id: order.id,
    user_id: user.id,
    provider: 'razorpay',
    provider_order_id: razorpayOrder?.id ?? null,
    amount: totalAmount,
    currency: 'INR',
    status: 'created',
    signature_verified: false,
    payment_method: paymentMethod === 'cod' ? 'cash_on_delivery' : null,
    gateway_response: {
      cart_id: cartId,
      payment_method: paymentMethod,
      coupon_discount_amount: couponDiscountAmount,
    },
  })
  if (paymentError) {
    await admin.from('orders').update({ status: 'cancelled' }).eq('id', order.id)
    throw paymentError
  }

  if (paymentMethod === 'cod') {
    if (couponId && couponDiscountAmount > 0) {
      const { error: redemptionError } = await admin
        .from('coupon_redemptions')
        .insert({
          coupon_id: couponId,
          order_id: order.id,
          user_id: user.id,
          discount_amount: couponDiscountAmount,
        })
      if (redemptionError) {
        const [{ error: orderUpdateError }, { error: paymentUpdateError }] = await Promise.all([
          admin.from('orders')
            .update({ status: 'cancelled', payment_status: 'failed' })
            .eq('id', order.id),
          admin.from('payments')
            .update({ status: 'failed', failure_reason: 'COD coupon redemption failed.' })
            .eq('order_id', order.id),
        ])
        if (orderUpdateError) console.error('Could not cancel COD order after coupon redemption failed.')
        if (paymentUpdateError) console.error('Could not mark COD payment failed after coupon redemption failed.')
        throw redemptionError
      }
    }

    const { data: shipment, error: shipmentError } = await admin
      .from('shipments')
      .insert({
        order_id: order.id,
        provider: 'shiprocket',
        courier_service: 'Shiprocket',
        status: 'pending',
        request_payload: {
          destination: shippingAddress,
          package: null,
        },
        response_payload: { booking_status: 'pending_configuration' },
      })
      .select('id')
      .single()
    let shipmentPending = !!shipmentError
    if (shipmentError) {
      console.error('COD order was created, but its Shiprocket shipment record could not be created.')
    } else {
      shipmentPending = await bookShiprocketShipment(admin, shipment.id, {
        order_number: order.order_number,
        total_amount: totalAmount,
        shipping_fee: shippingFee,
        shipping_address_snapshot: shippingAddress,
        customer_name: shippingAddress.recipient_name,
        customer_email: user.email ?? '',
        customer_phone: shippingAddress.phone,
      }, items.map((item) => ({
        product_name: item.variant!.product!.name,
        variant_name: item.variant!.variant_name,
        sku: item.variant!.sku,
        quantity: item.quantity,
        unit_price: Number(item.variant!.price),
        variant_id: item.variant!.id,
      })), true)
    }

    const { error: clearCartError } = await admin
      .from('cart_items')
      .delete()
      .eq('cart_id', cartId)
    if (clearCartError) console.error('COD order was created, but the bag could not be cleared.')

    return jsonResponse({
      success: true,
      orderId: order.id,
      cartCleared: !clearCartError,
      shipmentPending,
    })
  }

  if (!razorpayOrder) throw new Error('Razorpay order was not created.')
  return jsonResponse({
    orderId: order.id,
    razorpayOrderId: razorpayOrder.id,
    keyId: razorpayKeyId(),
    amount: amountInPaise,
    currency: 'INR',
  })
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return difference === 0
}

async function verifyPayment(request: Request, body: Record<string, unknown>) {
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in to verify your payment.' }, 401)
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL')
  const anonKey = requiredEnv('SUPABASE_ANON_KEY')
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !user) return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)

  const admin = createClient(
    supabaseUrl,
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const orderId = typeof body.orderId === 'string' ? body.orderId : ''
  const razorpayOrderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id : ''
  const razorpayPaymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id : ''
  const signature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature : ''
  const cartId = typeof body.cartId === 'string' ? body.cartId : ''
  if (!orderId || !razorpayOrderId || !razorpayPaymentId || !signature || !cartId) {
    return jsonResponse({ error: 'Razorpay returned incomplete payment details.' }, 400)
  }

  const { data: payment, error: paymentError } = await admin
    .from('payments')
    .select('id, order_id, provider_order_id, amount, currency, status, gateway_response')
    .eq('order_id', orderId)
    .eq('user_id', user.id)
    .eq('provider', 'razorpay')
    .maybeSingle()
  if (paymentError) throw paymentError
  if (!payment || payment.provider_order_id !== razorpayOrderId) {
    return jsonResponse({ error: 'The payment does not match this order.' }, 400)
  }
  if (payment.gateway_response?.cart_id !== cartId) {
    return jsonResponse({ error: 'The bag does not match this payment.' }, 400)
  }

  const { data: order, error: orderLookupError } = await admin
    .from('orders')
    .select('order_number, total_amount, shipping_fee, coupon_id, discount_amount, shipping_address_snapshot, customer_name, customer_email, customer_phone')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .single()
  if (orderLookupError) throw orderLookupError

  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(requiredEnv('RAZORPAY_KEY_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${razorpayOrderId}|${razorpayPaymentId}`),
  )
  const expectedSignature = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  if (!constantTimeEqual(expectedSignature, signature)) {
    return jsonResponse({ error: 'Razorpay payment signature verification failed.' }, 400)
  }

  const razorpayPaymentResponse = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}`,
    { headers: { Authorization: razorpayAuthorization() } },
  )
  if (!razorpayPaymentResponse.ok) {
    console.error('Razorpay payment lookup failed:', await razorpayPaymentResponse.text())
    return jsonResponse({ error: 'Could not confirm payment status with Razorpay.' }, 502)
  }
  const razorpayPayment = await razorpayPaymentResponse.json()
  if (
    razorpayPayment.order_id !== razorpayOrderId ||
    Number(razorpayPayment.amount) !== Math.round(Number(payment.amount) * 100) ||
    razorpayPayment.currency !== payment.currency
  ) {
    return jsonResponse({ error: 'The Razorpay payment details do not match the order total.' }, 400)
  }

  let finalPayment = razorpayPayment
  if (razorpayPayment.status === 'authorized') {
    const captureResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpayPaymentId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: razorpayAuthorization(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(Number(payment.amount) * 100),
          currency: payment.currency,
        }),
      },
    )
    if (!captureResponse.ok) {
      console.error('Razorpay capture failed:', await captureResponse.text())
      return jsonResponse({ error: 'Payment was authorized but could not be captured. Contact support before retrying.' }, 502)
    }
    finalPayment = await captureResponse.json()
  }
  if (finalPayment.status !== 'captured') {
    return jsonResponse({ error: 'Razorpay has not captured this payment yet.' }, 409)
  }

  const { data: cart, error: cartError } = await admin
    .from('carts')
    .select('id, user_id, status')
    .eq('id', cartId)
    .maybeSingle()
  if (cartError) throw cartError
  if (!cart || cart.user_id !== user.id || cart.status !== 'active') {
    return jsonResponse({ error: 'Payment succeeded, but the bag could not be confirmed. Contact support with payment ID.' }, 409)
  }

  const paidAt = new Date().toISOString()
  const { error: updatePaymentError } = await admin
    .from('payments')
    .update({
      provider_payment_id: razorpayPaymentId,
      signature_verified: true,
      status: 'captured',
      payment_method: finalPayment.method ?? null,
      gateway_response: {
        cart_id: cartId,
        coupon_discount_amount: payment.gateway_response?.coupon_discount_amount ?? 0,
        razorpay: finalPayment,
      },
      paid_at: paidAt,
    })
    .eq('id', payment.id)
  if (updatePaymentError) throw updatePaymentError

  const { error: updateOrderError } = await admin
    .from('orders')
    .update({ status: 'confirmed', payment_status: 'paid', paid_at: paidAt })
    .eq('id', orderId)
    .eq('user_id', user.id)
  if (updateOrderError) throw updateOrderError

  if (order.coupon_id && Number(order.discount_amount) > 0) {
    const couponDiscountAmount = Number(
      payment.gateway_response?.coupon_discount_amount ?? 0,
    )
    const { data: redemption, error: redemptionLookupError } = await admin
      .from('coupon_redemptions')
      .select('id')
      .eq('order_id', orderId)
      .maybeSingle()
    if (redemptionLookupError) throw redemptionLookupError
    if (!redemption && couponDiscountAmount > 0) {
      const { error: redemptionError } = await admin
        .from('coupon_redemptions')
        .insert({
          coupon_id: order.coupon_id,
          order_id: orderId,
          user_id: user.id,
          discount_amount: couponDiscountAmount,
        })
      if (redemptionError) throw redemptionError
    }
  }

  const { data: existingShipment, error: shipmentLookupError } = await admin
    .from('shipments')
    .select('id, status, awb_number, response_payload')
    .eq('order_id', orderId)
    .maybeSingle()
  if (shipmentLookupError) throw shipmentLookupError
  let shipmentPending = false
  if (existingShipment) {
    const providerShipmentId = Number(existingShipment.response_payload?.shiprocket_shipment_id)
    if (
      existingShipment.awb_number &&
      Number.isFinite(providerShipmentId) &&
      providerShipmentId > 0 &&
      existingShipment.response_payload?.pickup_status === 'pending'
    ) {
      shipmentPending = await retryShiprocketPickup(
        admin,
        existingShipment.id,
        providerShipmentId,
      )
    } else if (
      !existingShipment.awb_number &&
      existingShipment.status !== 'booked' &&
      !Number.isFinite(providerShipmentId)
    ) {
      const { data: shipmentItems, error: shipmentItemsError } = await admin
        .from('order_items')
        .select('product_name, variant_name, sku, quantity, unit_price, variant_id')
        .eq('order_id', orderId)
      if (shipmentItemsError) throw shipmentItemsError
      shipmentPending = await bookShiprocketShipment(
        admin,
        existingShipment.id,
        order,
        shipmentItems ?? [],
        false,
      )
    } else {
      shipmentPending =
        existingShipment.status !== 'booked' ||
        existingShipment.response_payload?.pickup_status === 'pending'
    }
  }
  if (!existingShipment) {
    const { data: shipmentItems, error: shipmentItemsError } = await admin
      .from('order_items')
      .select('product_name, variant_name, sku, quantity, unit_price, variant_id')
      .eq('order_id', orderId)
    if (shipmentItemsError) throw shipmentItemsError
    const { data: shipment, error: shipmentError } = await admin
      .from('shipments')
      .insert({
        order_id: orderId,
        provider: 'shiprocket',
        courier_service: 'Shiprocket',
        status: 'pending',
        request_payload: {
          destination: order.shipping_address_snapshot,
          package: null,
        },
        response_payload: { booking_status: 'pending_configuration' },
      })
      .select('id')
      .single()
    if (shipmentError) throw shipmentError
    shipmentPending = await bookShiprocketShipment(admin, shipment.id, order, shipmentItems ?? [])
  }

  const { error: clearCartError } = await admin
    .from('cart_items')
    .delete()
    .eq('cart_id', cartId)
  if (clearCartError) throw clearCartError

  return jsonResponse({ success: true, orderId, shipmentPending })
}

async function trackShipment(request: Request, body: Record<string, unknown>) {
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in to view shipment tracking.' }, 401)
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL')
  const anonKey = requiredEnv('SUPABASE_ANON_KEY')
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !user) {
    return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId : ''
  if (!orderId) return jsonResponse({ error: 'An order is required for tracking.' }, 400)

  const admin = createClient(
    supabaseUrl,
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const { data: order, error: orderError } = await admin
    .from('orders')
    .select('id')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (orderError) throw orderError
  if (!order) return jsonResponse({ error: 'This order could not be found.' }, 404)

  const { data: shipment, error: shipmentError } = await admin
    .from('shipments')
    .select('id, provider, consignment_number, awb_number, status, response_payload')
    .eq('order_id', orderId)
    .maybeSingle()
  if (shipmentError) throw shipmentError
  if (shipment?.provider !== 'shiprocket') {
    return jsonResponse({ error: 'Tracking is only available for Shiprocket shipments.' }, 409)
  }
  const referenceNumber = shipment?.awb_number || shipment?.consignment_number
  if (!referenceNumber) {
    return jsonResponse({ error: 'Shiprocket tracking is not available until an AWB is assigned.' }, 409)
  }

  const providerShipmentId = Number(shipment.response_payload?.shiprocket_shipment_id)
  if (
    Number.isFinite(providerShipmentId) &&
    providerShipmentId > 0 &&
    shipment.response_payload?.pickup_status === 'pending'
  ) {
    await retryShiprocketPickup(admin, shipment.id, providerShipmentId)
  }

  const token = await getShiprocketToken()
  const tracking = await shiprocketRequest(
    token,
    `/courier/track/awb/${encodeURIComponent(referenceNumber)}`,
  )
  const trackingData = tracking.tracking_data as Record<string, unknown> | undefined
  const trackDetails = Array.isArray(trackingData?.shipment_track)
    ? trackingData.shipment_track[0] as Record<string, unknown> | undefined
    : undefined
  const rawEvents = Array.isArray(trackingData?.shipment_track_activities)
    ? trackingData.shipment_track_activities
    : Array.isArray(trackDetails?.shipment_track_activities)
      ? trackDetails.shipment_track_activities
      : []
  const events = rawEvents.map((rawEvent) => {
    const event = rawEvent as Record<string, unknown>
    const date = typeof event.date === 'string' ? event.date : ''
    const spacedDate = date.match(/^(\d{2}) (\d{2}) (\d{4})(.*)$/)
    const parsedDate = spacedDate
      ? Date.parse(`${spacedDate[2]}/${spacedDate[1]}/${spacedDate[3]}${spacedDate[4]}`)
      : Date.parse(date)
    return {
      type: String(event.status ?? event['sr-status-label'] ?? ''),
      event_time: Number.isFinite(parsedDate) ? Math.floor(parsedDate / 1000) : undefined,
      hub_name: typeof event.location === 'string' ? event.location : null,
      customer_update: typeof event.activity === 'string' ? event.activity : null,
      failure_reason: null,
    }
  })
  const status = trackDetails?.current_status ??
    trackDetails?.shipment_status ??
    trackingData?.shipment_status ??
    'Shipment booked'

  const mappedStatus = mapShiprocketStatus(status)
  const estimatedDelivery = parseShiprocketDate(
    trackDetails?.edd ?? trackDetails?.expected_delivery_date ?? trackingData?.edd,
  )
  const pickedUpEvent = events.find((event) =>
    /picked.?up|collected by courier|handed to courier/i.test(`${event.type} ${event.customer_update ?? ''}`)
  )
  const deliveredEvent = events.find((event) =>
    /delivered|proof of delivery/i.test(`${event.type} ${event.customer_update ?? ''}`)
  )

  const { error: shipmentUpdateError } = await admin
    .from('shipments')
    .update({
      status: mappedStatus,
      ...(estimatedDelivery ? { estimated_delivery_date: estimatedDelivery.slice(0, 10) } : {}),
      ...(pickedUpEvent?.event_time
        ? { picked_up_at: new Date(pickedUpEvent.event_time * 1000).toISOString() }
        : {}),
      ...(deliveredEvent?.event_time
        ? { delivered_at: new Date(deliveredEvent.event_time * 1000).toISOString() }
        : {}),
      response_payload: {
        ...(shipment.response_payload && typeof shipment.response_payload === 'object'
          ? shipment.response_payload
          : {}),
        booking_status: 'booked',
        tracking_status: String(status),
        last_tracking_sync_at: new Date().toISOString(),
      },
    })
    .eq('id', shipment.id)
  if (shipmentUpdateError) {
    console.error('Could not persist Shiprocket tracking status:', shipmentUpdateError)
  }

  const { data: existingEvents, error: existingEventsError } = await admin
    .from('shipment_events')
    .select('event_code, status, event_time, location, description')
    .eq('shipment_id', shipment.id)
  if (existingEventsError) {
    console.error('Could not read shipment events:', existingEventsError)
  } else {
    const eventRows = events
      .filter((event) => event.event_time)
      .map((event, index) => ({
        shipment_id: shipment.id,
        event_code: String(event.type || `SHIPROCKET_${index}`),
        status: String(event.type || 'update'),
        description: event.customer_update,
        location: event.hub_name,
        event_time: new Date(event.event_time! * 1000).toISOString(),
        raw_event: event,
      }))
    const missingEvents = eventRows.filter((event) =>
      !existingEvents?.some((existing) =>
        existing.event_code === event.event_code &&
        existing.status === event.status &&
        existing.event_time === event.event_time &&
        existing.location === event.location &&
        existing.description === event.description
      )
    )
    if (missingEvents.length) {
      const { error: eventsInsertError } = await admin
        .from('shipment_events')
        .insert(missingEvents)
      if (eventsInsertError) console.error('Could not persist Shiprocket shipment events:', eventsInsertError)
    }
  }

  return jsonResponse({ reference_number: referenceNumber, status: String(status), events })
}

async function getCustomerOrders(request: Request) {
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in to view your orders.' }, 401)
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL')
  const authClient = createClient(supabaseUrl, requiredEnv('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !user) {
    return jsonResponse({ error: 'Your session has expired. Sign in again.' }, 401)
  }

  const admin = createClient(
    supabaseUrl,
    requiredEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const { data: orders, error: ordersError } = await admin
    .from('orders')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
  if (ordersError) throw ordersError
  if (!orders?.length) return jsonResponse([])

  const orderIds = orders.map((order) => order.id)
  const [{ data: items, error: itemsError }, { data: shipments, error: shipmentsError }, { data: payments, error: paymentsError }] =
    await Promise.all([
      admin.from('order_items').select('*').in('order_id', orderIds),
      admin.from('shipments').select('*').in('order_id', orderIds),
      admin.from('payments')
        .select('order_id, provider, payment_method')
        .eq('user_id', user.id)
        .in('order_id', orderIds),
    ])
  if (itemsError) throw itemsError
  if (shipmentsError) throw shipmentsError
  if (paymentsError) throw paymentsError

  return jsonResponse(orders.map((order) => {
    const payment = payments?.find((row) => row.order_id === order.id)
    return {
      ...order,
      items: items?.filter((item) => item.order_id === order.id) ?? [],
      shipment: shipments?.find((row) => row.order_id === order.id) ?? null,
      paymentMethod: payment?.payment_method === 'cash_on_delivery'
        ? 'cod'
        : payment?.payment_method ?? null,
    }
  }))
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  try {
    const body = await request.json() as Record<string, unknown>
    if (body.action === 'quote-shipping') return await quoteShipping(request, body)
    if (body.action === 'create-order') return await createOrder(request, body, 'razorpay')
    if (body.action === 'create-cod-order') return await createOrder(request, body, 'cod')
    if (body.action === 'verify-payment') return await verifyPayment(request, body)
    if (body.action === 'track-shipment') return await trackShipment(request, body)
    if (body.action === 'get-customer-orders') return await getCustomerOrders(request)
    return jsonResponse({ error: 'Unsupported payment action.' }, 400)
  } catch (error) {
    console.error('Checkout processing error:', error)
    return jsonResponse({ error: 'Checkout processing failed. Please try again.' }, 500)
  }
})
