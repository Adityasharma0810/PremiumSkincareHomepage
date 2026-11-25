import { useEffect, useRef, useState } from "react"

import { Icon, Button, type UIProduct } from "./storefront"
import {
  ConcernsPage,
  ProductDetailPage,
  BagPage,
  OrdersPage,
  AuthPage,
  readRoute,
  readProductSlug,
  type Route,
} from "./StorePages"
import { useAuth } from "@/store/auth-context"
import { useCart } from "@/store/cart-context"
import {
  getFeaturedProducts,
  getProductVariants,
  getProducts,
} from "@/services/products"
import { adaptProducts } from "@/lib/product-adapter"
import {
  createCodOrder,
  createRazorpayOrder,
  openRazorpayCheckout,
  verifyRazorpayPayment,
  type CheckoutMethod,
  type ShippingAddress,
} from "@/services/razorpay"
import type { Coupon, ProductVariant } from "@/lib/types"
import "./pages.css"

const reviews = [
  {
    quote:
      "My skin has never felt this happy. The Vitamin C serum is officially my morning non-negotiable.",
    name: "Ananya S.",
    city: "Mumbai",
    initials: "AS",
    color: "#9c715a",
  },
  {
    quote:
      "Finally, skincare that does what it says. Simple ingredients, real results. My glow is back!",
    name: "Priya M.",
    city: "Bengaluru",
    initials: "PM",
    color: "#87927c",
  },
  {
    quote:
      "The routine combo made skincare so easy. Even my mum asked what I’ve been using!",
    name: "Riya K.",
    city: "New Delhi",
    initials: "RK",
    color: "#b88769",
  },
  {
    quote:
      "Lightweight, gentle, and perfect for my sensitive skin. I’m already on my third bottle.",
    name: "Meera P.",
    city: "Pune",
    initials: "MP",
    color: "#a19080",
  },
]
const infoCopy: Record<string, string> = {
  "Our story":
    "Derma Aura was born from a vision to make a meaningful difference in the way people care for their skin. Rooted in dermatological science and inspired by the belief that healthy skin nurtures confidence, we strive to bring together innovation, quality, and care in every product we create. We believe skincare is more than treating a concern—it is about restoring comfort, embracing individuality, and helping people feel their best in their own skin. Every step of our journey reflects a simple promise: to care with purpose, innovate with passion, and inspire confidence that shines from within.",
  Shipping:
    "Free delivery on orders above ₹349. For orders below ₹350, delivery is calculated by Shiprocket using your delivery PIN code.",
  Returns:
    "Your peace of mind matters. For this concept, unopened products are eligible for return within 7 days of delivery. No purchases are processed in this demo.",
  FAQ: "Start simple: cleanse, treat, moisturise, and protect. Introduce one active at a time, patch test before use, and wear SPF every morning.",
  Contact:
    "We’d be happy to help with your skincare and order questions.",
  "Checkout preview":
    "Checkout uses Razorpay. Test keys simulate payments; live keys charge real payments.",
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute)
  const [productSlug, setProductSlug] = useState(readProductSlug)
  const [coupon, setCoupon] = useState<Coupon | null>(null)
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [panel, setPanel] = useState<"search" | null>(null)
  const [menu, setMenu] = useState(false)
  const [query, setQuery] = useState("")
  const [notice, setNotice] = useState("")
  const [info, setInfo] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [subscribed, setSubscribed] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [stage, setStage] = useState(0)
  const [products, setProducts] = useState<UIProduct[]>([])
  const [catalogueProducts, setCatalogueProducts] = useState<UIProduct[]>([])
  const [productLoadError, setProductLoadError] = useState("")
  const [auraShieldVariant, setAuraShieldVariant] = useState<ProductVariant | null>(null)
  const [auraShieldLoadError, setAuraShieldLoadError] = useState("")
  const [auraShieldAdding, setAuraShieldAdding] = useState(false)
  const [bundleAdding, setBundleAdding] = useState(false)
  const [expandedProducts, setExpandedProducts] = useState<string[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const serumRef = useRef<HTMLElement>(null)
  const auraShieldAddInProgress = useRef(false)
  const bundleAddInProgress = useRef(false)
  const catalogueRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLElement>(null)

  const { user, signIn, signUp, signOut: authSignOut } = useAuth()
  const {
    cartId,
    loading: cartLoading,
    summary,
    addToCart,
    setQuantity,
    removeItem,
    refresh: refreshCart,
  } = useCart()
  const count = summary?.itemCount ?? 0
  const sunscreenProduct = catalogueProducts.find((product) => {
    const name = product.name.toLowerCase()
    return name.includes("aura shield") && name.includes("sun")
  })
  const ceraAuraProduct = catalogueProducts.find((product) =>
    product.name.toLowerCase().includes("cera aura"),
  )
  const melaAuraProduct = catalogueProducts.find((product) => {
    const name = product.name.toLowerCase()
    return name.includes("mela aura") || (name.includes("mela") && name.includes("pigmentation"))
  })

  useEffect(() => {
    const syncRoute = () => {
      setRoute(readRoute())
      setProductSlug(readProductSlug())
      setMenu(false)
      setPanel(null)
      setInfo(null)
      if (window.location.hash.startsWith("#/")) {
        window.scrollTo({ top: 0, behavior: "instant" })
      } else {
        requestAnimationFrame(() =>
          document
            .getElementById(window.location.hash.slice(1))
            ?.scrollIntoView({ behavior: "smooth" }),
        )
      }
    }
    window.addEventListener("hashchange", syncRoute)
    return () => window.removeEventListener("hashchange", syncRoute)
  }, [])

  useEffect(() => {
    const titles = {
      home: "Skincare, with soul.",
      concerns: "Shop by skin concern",
      bag: "Your bag",
      orders: "My orders",
      "sign-in": "Sign in",
      product: "Product details",
    }
    document.title = `derma aura — ${titles[route]}`
    if (route !== "home")
      document
        .querySelector<HTMLElement>("main h1")
        ?.focus({ preventScroll: true })
  }, [route])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const [featured, catalogue] = await Promise.all([
          getFeaturedProducts(8),
          getProducts(),
        ])
        if (!mounted) return
        setProducts(adaptProducts(featured))
        setCatalogueProducts(adaptProducts(catalogue))
        const auraShieldProduct =
          catalogue.find(
            (product) =>
              product.name.trim().toLowerCase() === "aura shield sunscreen",
          ) ??
          catalogue.find(
            (product) => product.name.trim().toLowerCase() === "aura shield",
          )
        if (!auraShieldProduct) {
          setAuraShieldLoadError("Aura Shield Sunscreen is currently unavailable.")
        } else {
          try {
            const variants = await getProductVariants(auraShieldProduct.id)
            if (!mounted) return
            const active50gVariant = variants.find(
              (variant) =>
                variant.is_active &&
                variant.size_label?.replace(/\s+/g, "").toLowerCase() === "50g",
            )
            if (!active50gVariant) {
              setAuraShieldLoadError(
                "The active 50 g Aura Shield variant is currently unavailable.",
              )
            } else {
              setAuraShieldVariant(active50gVariant)
            }
          } catch (error) {
            console.error("Failed to load the Aura Shield variant", error)
            setAuraShieldLoadError(
              "Aura Shield details could not be loaded. Please try again later.",
            )
          }
        }
      } catch (err) {
        console.error("Failed to load initial data", err)
        setProductLoadError(
          err instanceof Error
            ? err.message
            : "The product catalogue could not be loaded.",
        )
      } finally {
        if (mounted) setDataLoading(false)
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  function navigate(destination: string) {
    setMenu(false)
    setPanel(null)
    setInfo(null)
    window.location.hash = `/${destination}`
  }

  async function checkout(
    shippingAddress?: ShippingAddress,
    paymentMethod: CheckoutMethod = "razorpay",
  ) {
    if (!count || checkoutLoading) return
    if (!user) {
      navigate("sign-in?next=bag")
      return
    }
    if (!shippingAddress) {
      setNotice("Enter your delivery address to continue.")
      return
    }
    if (!cartId) {
      setNotice("Your bag is still loading. Please try again.")
      return
    }
    setCheckoutLoading(true)
    try {
      if (paymentMethod === "cod") {
        const result = await createCodOrder(cartId, coupon?.code ?? null, shippingAddress)
        setCoupon(null)
        let cartRefreshFailed = false
        try {
          await refreshCart()
        } catch (refreshError) {
          cartRefreshFailed = true
          console.error("COD order was placed, but the bag could not be refreshed.", refreshError)
        }
        const messages = ["Your COD order is placed. Please pay the courier when it arrives."]
        if (!result.cartCleared) messages.push("Your bag could not be cleared; please don’t place the same order again.")
        if (cartRefreshFailed) messages.push("The bag view may need a refresh.")
        if (result.shipmentPending) messages.push("Shiprocket shipment setup or pickup booking is still pending.")
        setNotice(messages.join(" "))
        navigate("orders")
        return
      }

      const order = await createRazorpayOrder(
        cartId,
        coupon?.code ?? null,
        shippingAddress,
      )
      const payment = await openRazorpayCheckout({
        order,
        customer: {
          name: user.full_name ?? undefined,
          email: user.email ?? undefined,
        },
      })
      const result = await verifyRazorpayPayment({ orderId: order.orderId, cartId, payment })
      await refreshCart()
      setCoupon(null)
      setNotice(result.shipmentPending
        ? "Payment successful. Your order is confirmed; Shiprocket shipment setup is still pending."
        : "Payment successful. Your order is confirmed and the Shiprocket shipment is booked.")
    } catch (err) {
      console.error("Checkout failed", err)
      setNotice(err instanceof Error ? err.message : "Checkout could not be completed. Please try again.")
    } finally {
      setCheckoutLoading(false)
    }
  }

  function navigateAfterAuth() {
    const next = new URLSearchParams(window.location.hash.split("?")[1]).get("next")
    if (next === "orders" || next === "bag") navigate(next)
  }

  async function completeSignIn(emailValue: string, password: string) {
    await signIn(emailValue, password)
    navigateAfterAuth()
  }

  async function completeSignUp(emailValue: string, password: string) {
    const hasSession = await signUp(emailValue, password)
    if (hasSession) navigate("home")
    return hasSession
  }

  function handleAuthSignOut() {
    authSignOut()
    setNotice("You’ve signed out.")
    navigate("sign-in")
  }

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 40)
      if (serumRef.current) {
        const rect = serumRef.current.getBoundingClientRect()
        const progress =
          (window.innerHeight - rect.top) /
          (window.innerHeight + rect.height * 0.3)
        setStage(progress > 0.72 ? 2 : progress > 0.36 ? 1 : 0)
      }
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(""), 3000)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    document.body.style.overflow = panel || info ? "hidden" : ""
    const previousFocus = document.activeElement as HTMLElement | null
    if (panel || info)
      dialogRef.current?.querySelector<HTMLElement>("button")?.focus()
    const focusTimer =
      panel === "search"
        ? setTimeout(() => searchRef.current?.focus(), 50)
        : undefined
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPanel(null)
        setInfo(null)
        setMenu(false)
      }
      if (e.key === "Tab" && dialogRef.current) {
        const controls = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            "button, input, a[href]",
          ),
        ).filter((el) => !el.hasAttribute("disabled"))
        const first = controls[0],
          last = controls[controls.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener("keydown", close)
    return () => {
      clearTimeout(focusTimer)
      document.body.style.overflow = ""
      window.removeEventListener("keydown", close)
      previousFocus?.focus()
    }
  }, [panel, info])

  async function handleAddVariant(variantId: string, productName: string) {
    if (cartLoading) {
      setNotice("Your bag is still loading. Please try again.")
      return
    }
    try {
      await addToCart(variantId, 1)
      setNotice(`${productName} added to your bag`)
    } catch (error) {
      console.error("Could not add product to bag", error)
      setNotice(
        error instanceof Error
          ? error.message
          : "Could not add this item to your bag. Please try again.",
      )
    }
  }
  async function handleShopAuraShield() {
    if (auraShieldAddInProgress.current) return
    if (!auraShieldVariant) {
      setNotice(auraShieldLoadError || "Aura Shield Sunscreen is unavailable.")
      return
    }
    if (auraShieldVariant.stock_quantity <= 0) {
      setNotice("Aura Shield Sunscreen is currently out of stock.")
      return
    }
    if (cartLoading) {
      setNotice("Your bag is still loading. Please try again.")
      return
    }

    auraShieldAddInProgress.current = true
    setAuraShieldAdding(true)
    try {
      await addToCart(auraShieldVariant.id, 1)
      setNotice("Aura Shield added to your bag.")
      navigate("bag")
    } catch (error) {
      console.error("Could not add Aura Shield to bag", error)
      setNotice(
        error instanceof Error
          ? error.message
          : "Could not add Aura Shield to your bag. Please try again.",
      )
    } finally {
      auraShieldAddInProgress.current = false
      setAuraShieldAdding(false)
    }
  }
  async function handleShopBundle(variantIds: Array<string | null>, title: string) {
    if (bundleAddInProgress.current) return
    if (variantIds.some((variantId) => !variantId)) {
      setNotice("One or more products in this offer are currently unavailable.")
      return
    }
    if (cartLoading) {
      setNotice("Your bag is still loading. Please try again.")
      return
    }

    bundleAddInProgress.current = true
    setBundleAdding(true)
    let addedCount = 0
    try {
      for (const variantId of variantIds) {
        if (!variantId) throw new Error("One or more products in this offer are currently unavailable.")
        await addToCart(variantId, 1)
        addedCount += 1
      }
      setNotice(`${title} added to your bag with the offer savings.`)
      navigate("bag")
    } catch (error) {
      console.error("Could not add offer products to bag", error)
      setNotice(
        addedCount
          ? "Some offer products were added, but the full offer could not be completed. Please review your bag."
          : error instanceof Error
            ? error.message
            : "Could not add this offer to your bag. Please try again.",
      )
    } finally {
      bundleAddInProgress.current = false
      setBundleAdding(false)
    }
  }
  async function handleAdd(p: UIProduct) {
    if (!p.variantId) {
      setNotice(`${p.name} is not available right now.`)
      return
    }
    await handleAddVariant(p.variantId, p.name)
  }
  function shop() {
    setMenu(false)
    if (route !== "home") navigate("concerns")
    else document.getElementById("shop")?.scrollIntoView({ behavior: "smooth" })
  }
  function scrollCatalogue(direction: -1 | 1) {
    const catalogue = catalogueRef.current
    if (!catalogue) return
    catalogue.scrollBy({
      left: direction * catalogue.clientWidth * 0.8,
      behavior: "smooth",
    })
  }
  async function handleChangeQuantity(itemId: string, quantity: number) {
    await setQuantity(itemId, quantity)
  }

  const productCard = (p: UIProduct, duplicate = false) => {
    const expanded = expandedProducts.includes(p.id)
    const category = p.type.length <= 30 ? p.type : null
    const description =
      p.shortDescription ?? (p.type.length > 30 ? p.type : null)

    return (
      <article
        className={`product-card${expanded ? " is-expanded" : ""}`}
        key={`${p.id}-${duplicate}`}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("a, button")) {
            return
          }
          window.location.hash = `/product/${encodeURIComponent(p.slug)}`
        }}
      >
      <a
        tabIndex={duplicate ? -1 : undefined}
        className={`product-art art-${p.color}`}
        href={`#/product/${encodeURIComponent(p.slug)}`}
        aria-label={`View ${p.name}`}
      >
        {p.badge && (
          <span className={`badge ${p.badge === "New" ? "sage-badge" : ""}`}>
            {p.badge}
          </span>
        )}
        {p.imageUrl ? (
          <img className="product-photo" src={p.imageUrl} alt={p.name} />
        ) : (
          <span className="product-image-unavailable">Product image unavailable</span>
        )}
        <span className="product-quick" aria-hidden="true">
          <Icon name="arrow" size={17} />
        </span>
      </a>
      <div className="product-details product-card-details">
        {category && <span className="eyebrow product-category">{category}</span>}
        <h3>
          <a
            tabIndex={duplicate ? -1 : undefined}
            href={`#/product/${encodeURIComponent(p.slug)}`}
          >
            {p.name}
          </a>
        </h3>
        {description && (
          <>
            <button
              type="button"
              className="description-toggle"
              tabIndex={duplicate ? -1 : undefined}
              aria-expanded={expanded}
              onClick={() =>
                setExpandedProducts((current) =>
                  expanded
                    ? current.filter((id) => id !== p.id)
                    : [...current, p.id],
                )
              }
            >
              {expanded ? "Hide description" : "View description"}
            </button>
            {expanded && (
              <p className="product-card-description">{description}</p>
            )}
          </>
        )}
        <div className="product-card-price">
          {p.price != null && <span className="product-price">₹{p.price}</span>}
          {p.price != null && p.old != null && p.old > p.price && (
            <>
              <del>₹{p.old}</del>
              <strong>{Math.round(((p.old - p.price) / p.old) * 100)}% OFF</strong>
            </>
          )}
        </div>
        <div className="product-card-actions">
          <button
            tabIndex={duplicate ? -1 : undefined}
            className="add-button"
            onClick={() => handleAdd(p)}
          >
            Add to cart
          </button>
        </div>
      </div>
      </article>
    )
  }
  return (
    <>
      {!dataLoading && (
            <>
              <header className={`nav ${scrolled ? "scrolled" : ""}`}>
                <div className="nav-inner">
                  <button
                    className="icon-button mobile-menu"
                    aria-label="Open navigation"
                    aria-expanded={menu}
                    onClick={() => setMenu(!menu)}
                  >
                    <Icon name={menu ? "close" : "menu"} />
                  </button>
                  <a className="logo" href="#/" aria-label="derma aura home">
                    <img
                      src="/derma-aura-nav-logo.png"
                      alt="Derma Aura"
                    />
                  </a>
                  <nav
                    className={menu ? "links open" : "links"}
                    aria-label="Main navigation"
                  >
                    <button onClick={shop}>
                      Shop <span>⌄</span>
                    </button>
                    <button
                      onClick={() => {
                        navigate("concerns")
                      }}
                    >
                      Products <span>⌄</span>
                    </button>
                    <a href="#shop" onClick={() => setMenu(false)}>
                      Our catalogue
                    </a>
                    <button
                      onClick={() => {
                        setInfo("Our story")
                        setMenu(false)
                      }}
                    >
                      Our story
                    </button>
                    <button onClick={() => navigate("orders")}>My orders</button>
                    <button
                      className="mobile-account-link"
                      onClick={() => navigate("sign-in")}
                    >
                      {user ? "Your account" : "Sign in"}
                    </button>
                  </nav>
                  <div className="nav-actions">
                    <button
                      className="icon-button desktop-action"
                      aria-label="Search products"
                      onClick={() => setPanel("search")}
                    >
                      <Icon name="search" />
                    </button>
                    <button
                      className="icon-button desktop-action"
                      aria-label={
                        user
                          ? `Your account, ${user.full_name ?? user.email}`
                          : "Sign in or create an account"
                      }
                      onClick={() => navigate("sign-in")}
                    >
                      <Icon name="user" />
                    </button>
                    <button
                      className="icon-button bag-button"
                      aria-label={`Open bag, ${count} items`}
                      onClick={() => navigate("bag")}
                    >
                      <Icon name="bag" />
                      <span className="cart-count">{count}</span>
                    </button>
                  </div>
                </div>
              </header>
              {route === "product" ? (
                <ProductDetailPage
                  slug={productSlug}
                  onAddToCart={handleAddVariant}
                />
              ) : route === "concerns" ? (
                <ConcernsPage />
              ) : route === "bag" ? (
                <BagPage
                  count={count}
                  user={user}
                  onCheckout={checkout}
                  coupon={coupon}
                  setCoupon={setCoupon}
                  checkoutLoading={checkoutLoading}
                  summary={summary}
                  setQuantity={handleChangeQuantity}
                  removeItem={removeItem}
                />
              ) : route === "orders" ? (
                <OrdersPage userId={user?.id ?? null} />
              ) : route === "sign-in" ? (
                <AuthPage
                  user={user}
                  onComplete={completeSignIn}
                  onCreateAccount={completeSignUp}
                  onSignOut={handleAuthSignOut}
                />
              ) : (
                <main>
                  <section className="brand-hero" aria-labelledby="brand-hero-title">
                    <div className="brand-hero-inner">
                      <div className="brand-hero-copy">
                        <h1 id="brand-hero-title">
                          Beauty that begins
                          <br />
                          <em>Beneath the Surface.</em>
                        </h1>
                        <p>Thoughtful skincare for your everyday.</p>
                        <ul className="brand-hero-trust" aria-label="Product assurances">
                          <li><Icon name="check" size={15} /><span>Clinically Tested</span></li>
                          <li><Icon name="shield" size={15} /><span>Dermatologically Recommended</span></li>
                        </ul>
                        <div className="brand-hero-actions">
                          <button
                            className="brand-hero-primary"
                            onClick={() =>
                              document
                                .getElementById("shop")
                                ?.scrollIntoView({ behavior: "smooth" })
                            }
                          >
                            Shop the collection <Icon name="arrow" size={18} />
                          </button>
                          <button
                            className="brand-hero-secondary"
                            onClick={() => setInfo("Our story")}
                          >
                            Discover our story
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                  <section className="offer-section section-shell" aria-labelledby="offer-heading">
                    <div className="offer-heading">
                      <span className="eyebrow">A LITTLE MORE GLOW FOR LESS</span>
                      <h2 id="offer-heading">Thoughtful <em>pairings.</em></h2>
                    </div>
                    <div className="offer-grid">
                      <article className="offer-card">
                        <div className="offer-products" aria-label="Aura Shield Sunscreen and Cera Aura Moisturizer">
                          <img
                            src={sunscreenProduct?.imageUrl || "/images/Derma%20Aura%20Aura%20Shield%20Sunscreen%20Tube.png"}
                            alt="Aura Shield Sunscreen"
                          />
                          <img
                            src={ceraAuraProduct?.imageUrl || "/images/Derma%20Aura%20Hydrating%20Moisturizer%20Tube.png"}
                            alt="Cera Aura Moisturizer"
                          />
                        </div>
                        <div className="offer-copy">
                          <span className="offer-tag">THE DAILY DUO</span>
                          <h3>Aura Shield Sunscreen + Cera Aura Moisturizer</h3>
                          <p>Everyday hydration and sun care, together.</p>
                          <div className="offer-price">
                            <del>₹920</del>
                            <strong>₹849</strong>
                            <span>Save ₹71</span>
                          </div>
                          <span className="offer-delivery">Free delivery included</span>
                          <button
                            className="offer-button"
                            type="button"
                            disabled={
                              bundleAdding ||
                              cartLoading ||
                              dataLoading ||
                              !sunscreenProduct?.variantId ||
                              !ceraAuraProduct?.variantId
                            }
                            onClick={() =>
                              handleShopBundle(
                                [sunscreenProduct?.variantId ?? null, ceraAuraProduct?.variantId ?? null],
                                "The Daily Duo",
                              )
                            }
                          >
                            {bundleAdding ? "Adding offer…" : "Shop now"}
                            <Icon name="arrow" size={17} />
                          </button>
                        </div>
                      </article>
                      <article className="offer-card offer-card-featured">
                        <div className="offer-products offer-products-three" aria-label="Aura Shield Sunscreen, Cera Aura Moisturizer and Mela Aura Anti-Pigmentation Cream">
                          <img
                            src={sunscreenProduct?.imageUrl || "/images/Derma%20Aura%20Aura%20Shield%20Sunscreen%20Tube.png"}
                            alt="Aura Shield Sunscreen"
                          />
                          <img
                            src={ceraAuraProduct?.imageUrl || "/images/Derma%20Aura%20Hydrating%20Moisturizer%20Tube.png"}
                            alt="Cera Aura Moisturizer"
                          />
                          {melaAuraProduct?.imageUrl ? (
                            <img src={melaAuraProduct.imageUrl} alt="Mela Aura Anti-Pigmentation Cream" />
                          ) : (
                            <span className="offer-image-placeholder">Mela Aura</span>
                          )}
                        </div>
                        <div className="offer-copy">
                          <span className="offer-tag">THE COMPLETE RITUAL</span>
                          <h3>Sun protection, hydration + pigmentation care</h3>
                          <p>Aura Shield + Cera Aura + Mela Aura</p>
                          <div className="offer-price">
                            <del>₹1,300</del>
                            <strong>₹1,199</strong>
                            <span>Save ₹101</span>
                          </div>
                          <span className="offer-delivery">Free delivery included</span>
                          <button
                            className="offer-button"
                            type="button"
                            disabled={
                              bundleAdding ||
                              cartLoading ||
                              dataLoading ||
                              !sunscreenProduct?.variantId ||
                              !ceraAuraProduct?.variantId ||
                              !melaAuraProduct?.variantId
                            }
                            onClick={() =>
                              handleShopBundle(
                                [
                                  sunscreenProduct?.variantId ?? null,
                                  ceraAuraProduct?.variantId ?? null,
                                  melaAuraProduct?.variantId ?? null,
                                ],
                                "The Complete Ritual",
                              )
                            }
                          >
                            {bundleAdding ? "Adding offer…" : "Shop now"}
                            <Icon name="arrow" size={17} />
                          </button>
                        </div>
                      </article>
                    </div>
                  </section>
                  <section className="shop-section catalogue-section" id="shop">
                    <div className="section-heading section-shell">
                      <div>
                        <span className="eyebrow">THE DERMA AURA COLLECTION</span>
                        <h2>
                          Discover our <em>collection.</em>
                        </h2>
                      </div>
                      <div className="catalogue-actions">
                        <button
                          className="catalogue-scroll-button scroll-left"
                          type="button"
                          aria-label="Scroll products left"
                          onClick={() => scrollCatalogue(-1)}
                        >
                          <Icon name="arrow" size={18} />
                        </button>
                        <button
                          className="catalogue-scroll-button scroll-right"
                          type="button"
                          aria-label="Scroll products right"
                          onClick={() => scrollCatalogue(1)}
                        >
                          <Icon name="arrow" size={18} />
                        </button>
                        <button
                          className="text-link"
                          onClick={() => {
                            setQuery("")
                            setPanel("search")
                          }}
                        >
                          Browse all products <Icon name="arrow" size={18} />
                        </button>
                      </div>
                    </div>
                    {productLoadError ? (
                      <p className="catalogue-message" role="alert">
                        We couldn’t load the catalogue. Please try again later.
                      </p>
                    ) : catalogueProducts.length === 0 ? (
                      <p className="catalogue-message" role="status">
                        No products are available right now.
                      </p>
                    ) : (
                      <div
                        className="catalogue-viewport"
                        ref={catalogueRef}
                        role="region"
                        aria-label="Skincare product catalogue"
                        tabIndex={0}
                      >
                        <div className="catalogue-track">
                          {catalogueProducts.map((p) => productCard(p))}
                        </div>
                      </div>
                    )}
                    <div className="marquee-caption">
                      <span className="moving-dot" /> Explore every product in the collection.
                      <span className="swipe-note">Swipe or use arrows to explore</span>
                    </div>
                    <div className="trust-strip">
                      <span>
                        <Icon name="leaf" size={17} /> Kind to your skin
                      </span>
                      <i />
                      <span>
                        <Icon name="shield" size={17} /> Dermatologically tested
                      </span>
                      <i />
                      <span>
                        <Icon name="drop" size={17} /> No unnecessary nasties
                      </span>
                      <i />
                      <span>
                        <span className="india-mark">IN</span> Made for Indian skin
                      </span>
                    </div>
                  </section>
                  <section
                    className={`serum-section stage-${stage}`}
                    id="ingredients"
                    ref={serumRef}
                  >
                    <div className="section-heading centered">
                      <span className="eyebrow">
                        AURA SHIELD SUNSCREEN
                      </span>
                      <h2>Meet your everyday sun shield.</h2>
                      <p>
                        Discover our daily essential: Aura Shield Sunscreen.
                      </p>
                      <span className="shield-product-type">
                        Broad-Spectrum Hybrid-Filter Sunscreen
                      </span>
                    </div>
                    <div className="serum-anatomy">
                      <div className="glow-orbit orbit-one" />
                      <div className="glow-orbit orbit-two" />
                      <div className="serum-center">
                        <div className="serum-glow" />
                        <img
                          className="shield-product-image"
                          src="/images/Derma%20Aura%20Aura%20Shield%20Sunscreen%20Tube.png"
                          alt="Derma Aura Aura Shield Sunscreen tube, SPF 50 PA+++, 50 g"
                        />
                        <span className="floating-drop drop-one" />
                        <span className="floating-drop drop-two" />
                        <span className="floating-drop drop-three" />
                      </div>
                      <div className="ingredient ingredient-c">
                        <div className="ingredient-icon">
                          <Icon name="sun" />
                        </div>
                        <div>
                          <h3>Organic + Mineral Filters</h3>
                          <p>
                            Ethylhexyl methoxycinnamate, avobenzone, zinc oxide
                            and titanium dioxide together.
                          </p>
                        </div>
                        <span className="callout-line" />
                      </div>
                      <div className="ingredient ingredient-n">
                        <div className="ingredient-icon">
                          <Icon name="drop" />
                        </div>
                        <div>
                          <h3>Iron Oxides</h3>
                          <p>
                            Help block visible light, a recognised melasma
                            relapse trigger.
                          </p>
                        </div>
                        <span className="callout-line" />
                      </div>
                      <div className="ingredient ingredient-h">
                        <div className="ingredient-icon">
                          <Icon name="drop" />
                        </div>
                        <div>
                          <h3>Phospholipids</h3>
                          <p>
                            Improve spreadability and absorption, leaving no
                            visible white patches.
                          </p>
                        </div>
                        <span className="callout-line" />
                      </div>
                      <div className="ingredient ingredient-e">
                        <div className="ingredient-icon">
                          <Icon name="shield" />
                        </div>
                        <div>
                          <h3>Suncat DE Booster</h3>
                          <p>
                            Supports SPF performance, UVA/UVB balance and
                            photostability.
                          </p>
                        </div>
                        <span className="callout-line" />
                      </div>
                    </div>
                    <div className="serum-bottom">
                      <div className="serum-purchase">
                        <div className="shield-price">
                          <strong>
                            {auraShieldVariant
                              ? `₹${Number(auraShieldVariant.price).toLocaleString("en-IN")}`
                              : "Price unavailable"}
                          </strong>
                          {auraShieldVariant && (
                            <span>
                              {auraShieldVariant.size_label?.replace(
                                /^\s*50\s*g\s*$/i,
                                "50 g",
                              )}{" "}
                              · SPF 50 PA+++
                            </span>
                          )}
                        </div>
                        <button
                          className="button"
                          type="button"
                          disabled={
                            !auraShieldVariant ||
                            auraShieldVariant.stock_quantity <= 0 ||
                            auraShieldAdding ||
                            cartLoading
                          }
                          onClick={handleShopAuraShield}
                        >
                          {auraShieldAdding ? "Adding to bag…" : "Shop Aura Shield"}
                          <Icon name="arrow" size={17} />
                        </button>
                      </div>
                      {auraShieldLoadError && !auraShieldVariant && (
                        <p className="shield-availability" role="alert">
                          {auraShieldLoadError}
                        </p>
                      )}
                      <p>
                        Broader shield. Zero white cast. Visibly brighter skin.
                      </p>
                    </div>
                    <div
                      className="stage-indicator"
                      aria-label={`Sunscreen animation frame ${stage + 1} of 3`}
                    >
                      {["The shield", "The filters", "Everyday SPF"].map((label, i) => (
                        <button
                          key={label}
                          className={stage === i ? "active" : ""}
                          onClick={() => setStage(i)}
                          aria-label={`Show ${label}`}
                        >
                          <span />
                          {label}
                        </button>
                      ))}
                    </div>
                  </section>
                  <section className="review-section" id="reviews">
                    <div className="section-heading centered">
                      <span className="eyebrow">REAL SKIN. REAL STORIES.</span>
                      <h2>
                        Loved by 50,000+ <em>skin journeys.</em>
                      </h2>
                      <p>Not just a glow. A feeling.</p>
                    </div>
                    <div className="marquee reviews-marquee">
                      <div className="marquee-track review-track">
                        {[false, true].map((duplicate) => (
                          <div
                            className="review-group"
                            key={String(duplicate)}
                            aria-hidden={duplicate || undefined}
                          >
                            {reviews.map((r, i) => (
                              <article className="review-card" key={r.name}>
                                <div className="review-top">
                                  <span className="stars">★★★★★</span>
                                  <span className="review-product">
                                    {
                                      [
                                        "Vitamin C Glow Serum",
                                        "The Daily Essentials",
                                        "Routine Glow Combo",
                                        "Hydra Boost Serum",
                                      ][i]
                                    }
                                  </span>
                                </div>
                                <blockquote>“{r.quote}”</blockquote>
                                <div className="review-person">
                                  <span
                                    className="avatar"
                                    style={{ background: r.color }}
                                  >
                                    {r.initials}
                                  </span>
                                  <div>
                                    <strong>{r.name}</strong>
                                    <span>{r.city}</span>
                                  </div>
                                  <span className="verified">
                                    <Icon name="check" size={12} /> Verified buyer
                                  </span>
                                </div>
                              </article>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="review-summary">
                      <span className="stars">★★★★★</span>
                      <span>
                        <strong>4.9 out of 5</strong> from our ever-growing derma aura family
                      </span>
                    </div>
                  </section>
                  <section className="newsletter section-shell">
                    <div>
                      <span className="eyebrow">A LITTLE LETTER. A LITTLE LOVE.</span>
                      <h2>
                        Good skin days, <em>in your inbox.</em>
                      </h2>
                      <p>Fresh drops, skin wisdom, and 10% off your first order.</p>
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        try {
                          const { subscribeNewsletter } = await import(
                            "@/services/newsletter"
                          )
                          await subscribeNewsletter(email)
                          setSubscribed(true)
                        } catch (err) {
                          console.error("Newsletter signup failed", err)
                          setSubscribed(true)
                        }
                      }}
                    >
                      <label htmlFor="email" className="sr-only">
                        Email address
                      </label>
                      <div className="newsletter-field">
                        <input
                          id="email"
                          type="email"
                          placeholder="Your email address"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value)
                            setSubscribed(false)
                          }}
                          required
                        />
                        <button type="submit" aria-label="Join the derma aura newsletter">
                          <Icon name={subscribed ? "check" : "arrow"} />
                        </button>
                      </div>
                      <small aria-live="polite">
                        {subscribed
                          ? "Demo complete. Your welcome code: GLOW10."
                          : "Only the good stuff. Pinky promise."}
                      </small>
                    </form>
                  </section>
                </main>
              )}
              <footer>
                <div className="footer-main section-shell">
                  <div className="footer-brand">
                    <a href="#/" className="logo">
                      derma aura<span>®</span>
                    </a>
                    <p>
                      Skincare, with soul.
                      <br />
                      Made for your skin. And your everyday.
                    </p>
                    <div className="socials">
                      <a
                        aria-label="Instagram"
                        href="https://www.instagram.com/dermaauraindia?avpt=MXU0c2dtaXcwa3VpbA=="
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Icon name="instagram" size={19} />
                      </a>
                      <button
                        aria-label="Pinterest"
                        onClick={() => setInfo("Our story")}
                      >
                        p
                      </button>
                      <button
                        aria-label="Facebook"
                        onClick={() => setInfo("Our story")}
                      >
                        f
                      </button>
                    </div>
                  </div>
                  <div className="footer-column">
                    <h3>Shop</h3>
                    {[
                      "All skincare",
                      "Bestsellers",
                      "Routine combos",
                      "New arrivals",
                    ].map((s) => (
                      <button key={s} onClick={shop}>
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="footer-column">
                    <h3>By concern</h3>
                    {[
                      "Dullness & pigmentation",
                      "Dryness & dehydration",
                      "Acne & blemishes",
                      "Sun protection",
                    ].map((s, i) => (
                      <button
                        key={s}
                        onClick={() => {
                          navigate(
                            `concerns?concern=${["dullness", "dryness", "acne", "sun"][i]}`,
                          )
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="footer-column">
                    <h3>Here to help</h3>
                    {["Shipping", "Returns", "FAQ", "Contact"].map((s) => (
                      <button key={s} onClick={() => setInfo(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="footer-column">
                    <h3>The derma aura way</h3>
                    {["Our story", "Our ingredients", "Our community"].map((s, i) => (
                      <button
                        key={s}
                        onClick={() =>
                          i === 0
                            ? setInfo(s)
                            : route === "home"
                              ? document
                                  .getElementById(i === 1 ? "ingredients" : "reviews")
                                  ?.scrollIntoView({ behavior: "smooth" })
                              : (window.location.hash =
                                  i === 1 ? "ingredients" : "reviews")
                        }
                      >
                        {s}
                      </button>
                    ))}
                    <span className="made-india">Thoughtfully made in India.</span>
                  </div>
                </div>
                <div className="footer-bottom section-shell">
                  <span>
                    © {new Date().getFullYear()} derma aura skincare. A little care goes a
                    long way.
                  </span>
                  <div>
                    <button onClick={() => setInfo("Privacy & terms")}>Privacy</button>
                    <button onClick={() => setInfo("Privacy & terms")}>Terms</button>
                  </div>
                  <div className="payments">
                    <span>UPI</span>
                    <span>VISA</span>
                    <span className="mastercard">
                      <i />
                      <i />
                    </span>
                    <span>COD</span>
                    <Icon name="shield" size={15} />
                  </div>
                </div>
              </footer>
              <button
                className="whatsapp"
                aria-label="Open skincare help"
                onClick={() => setInfo("Need a little skin guidance?")}
              >
                <Icon name="chat" size={25} />
              </button>
              {(panel || info) && (
                <div
                  className="modal-overlay"
                  onClick={() => {
                    setPanel(null)
                    setInfo(null)
                  }}
                >
                  <section
                    ref={dialogRef}
                    className="dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-label={info || "Find your skincare"}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      className="icon-button dialog-close"
                      aria-label="Close dialog"
                      onClick={() => {
                        setPanel(null)
                        setInfo(null)
                      }}
                    >
                      <Icon name="close" />
                    </button>
                    {info ? (
                      <>
                        <span className="eyebrow">THE DERMA AURA WAY</span>
                        <h2>{info}</h2>
                        <p className="info-text">
                          {infoCopy[info] ||
                            (info === "Privacy & terms"
                              ? "This is a demonstration storefront. No payment or personal account data is collected. Newsletter entries are sent to Supabase and stored in the newsletter_subscribers table."
                              : "Let’s keep it simple: cleanse gently, treat thoughtfully, moisturise daily, and always wear SPF. New to actives? Start with our Vitamin C serum two or three mornings a week and patch test first.")}{" "}
                        </p>
                        {info === "Our story" && (
                          <p className="story-tagline">Derma Aura — The science behind your glow.</p>
                        )}
                        {(info === "Our story" || info === "Contact") && (
                          <address className="contact-details">
                            <strong>Contact us</strong>
                            <a href="tel:+918105241814">+91 81052 41814</a>
                            <a href="tel:+919448570617">+91 94485 70617</a>
                            <strong>Email</strong>
                            <a href="mailto:Info@dermaaura.health">Info@dermaaura.health</a>
                            <a
                              href="https://www.instagram.com/dermaauraindia?avpt=MXU0c2dtaXcwa3VpbA=="
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Instagram
                            </a>
                          </address>
                        )}
                        <Button
                          onClick={() => {
                            setInfo(null)
                            shop()
                          }}
                        >
                          Find your essentials
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className="eyebrow">LET’S FIND YOUR EVERYDAY</span>
                        <h2>A little care, just for you.</h2>
                        <div className="search-field">
                          <Icon name="search" />
                          <input
                            ref={searchRef}
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Try serum, hydration, sunscreen…"
                          />
                        </div>
                        <div className="search-tags">
                          {["All", "Serum", "Cleanser", "Sunscreen", "Moisturiser"].map(
                            (tag) => (
                              <button
                                className={
                                  query === tag || (!query && tag === "All")
                                    ? "selected"
                                    : ""
                                }
                                key={tag}
                                onClick={() => setQuery(tag === "All" ? "" : tag)}
                              >
                                {tag}
                              </button>
                            ),
                          )}
                        </div>
                        <div className="search-results">
                          {products
                            .filter((p) =>
                              `${p.name} ${p.type}`
                                .toLowerCase()
                                .includes(query.toLowerCase()),
                            )
                            .map((p) => (
                              <div className="search-result" key={p.id}>
                                <div className={`search-thumb art-${p.color}`}>
                                  {p.imageUrl ? (
                                    <img src={p.imageUrl} alt="" />
                                  ) : (
                                    <span className="product-image-unavailable">
                                      Product image unavailable
                                    </span>
                                  )}
                                </div>
                                <div>
                                  <h3>{p.name}</h3>
                                  {p.price != null && <span>₹{p.price}</span>}
                                </div>
                                <button className="add-button" onClick={() => handleAdd(p)}>
                                  <Icon name="plus" size={14} /> Add
                                </button>
                              </div>
                            ))}
                          {!products.some((p) =>
                            `${p.name} ${p.type}`
                              .toLowerCase()
                              .includes(query.toLowerCase()),
                          ) && (
                            <p className="no-results">
                              No matches just yet. Try “serum” or explore all
                              essentials.
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </section>
                </div>
              )}
            </>
          )}
      {notice && (
        <div className="toast" role="status">
          <Icon name="check" size={18} />
          {notice}
        </div>
      )}
        </>
  )
}
