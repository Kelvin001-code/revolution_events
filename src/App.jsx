import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './styles/revolution.css'
import AdminApp from './admin/AdminApp.jsx'
import {
  clients as defaultClients,
  services as defaultServices,
} from './data/defaultContent.js'
import { galleryCategories } from './data/gallery.js'
import SeasonalDecorations from './components/SeasonalDecorations.jsx'
import {
  defaultWebsiteAppearance,
  resolvePageVisibility,
  resolvePageTheme,
  visitorThemePreferenceKey,
  websiteAppearanceUpdateKey,
} from './data/appearance.js'
import { apiFetch } from './api.js'

const asset = (filename) => {
  if (typeof filename !== 'string' || !filename) return ''
  if (/^(https?:|data:|blob:)/i.test(filename) || filename.startsWith('/')) return filename
  return `${import.meta.env.BASE_URL}${filename.split('/').map(encodeURIComponent).join('/')}`
}

const navigation = [
  { key: 'home', label: 'Home', href: '#home' },
  { key: 'about', label: 'About', href: '#about' },
  { key: 'services', label: 'Services', href: '#services' },
  { key: 'work', label: 'Our work', href: '#work' },
  { key: 'ledAv', label: 'LED & AV', href: '#led-av' },
  { key: 'insights', label: 'Insights', href: '#insights' },
  { key: 'contact', label: 'Contact', href: '#contact' },
]

const filters = [{ label: 'All work', value: 'all' }, ...galleryCategories]
const baseUrl = import.meta.env.BASE_URL
const canonicalOrigin = 'https://revolutionevents.co.tz'
const servicePriority = new Map([
  'high-definition led screens',
  'fireworks & pyrotechnics',
  'marquee & tent hire',
  'projection mapping',
  'visual effects',
].map((title, index) => [title, index]))

function orderServices(services) {
  const sortOrder = (service) => {
    const explicitOrder = Number(service.number)
    if (Number.isFinite(explicitOrder) && String(service.number).trim()) return explicitOrder
    return servicePriority.get(service.title.toLowerCase()) ?? Number.MAX_SAFE_INTEGER
  }
  return [...services].sort((first, second) => sortOrder(first) - sortOrder(second))
}

function slideshowIdentity(image) {
  return image.id || image.url
}

function createTrackSlides(images) {
  if (!images.length) return []
  const reversedSlides = images
    .map((image, logicalIndex) => ({ image, logicalIndex }))
    .reverse()
  return [
    { image: images[0], logicalIndex: 0, key: `leading-${slideshowIdentity(images[0])}` },
    ...reversedSlides.map(({ image, logicalIndex }, index) => ({
      image,
      logicalIndex,
      key: `first-pass-${index}-${slideshowIdentity(image)}`,
    })),
    ...reversedSlides.map(({ image, logicalIndex }, index) => ({
      image,
      logicalIndex,
      key: `second-pass-${index}-${slideshowIdentity(image)}`,
    })),
  ]
}

function useWebsiteAppearance() {
  const [appearance, setAppearance] = useState(defaultWebsiteAppearance)

  useEffect(() => {
    let active = true
    const loadAppearance = async () => {
      try {
        const response = await apiFetch('/public/appearance')
        if (!response.ok) throw new Error('Could not load website appearance settings.')
        const { appearance: settings } = await response.json()
        if (active) setAppearance(settings)
      } catch (error) {
        console.error('Website appearance settings could not be loaded:', error)
      }
    }
    const handleAppearanceUpdate = (event) => {
      if (event.key === websiteAppearanceUpdateKey) loadAppearance()
    }
    loadAppearance()
    window.addEventListener('storage', handleAppearanceUpdate)
    return () => {
      active = false
      window.removeEventListener('storage', handleAppearanceUpdate)
    }
  }, [])

  return appearance
}

function useVisitorTheme(appearance) {
  const [visitorTheme, setVisitorTheme] = useState(() => {
    const savedTheme = window.localStorage.getItem(visitorThemePreferenceKey)
    return savedTheme === 'light' || savedTheme === 'night' ? savedTheme : null
  })
  const [systemTheme, setSystemTheme] = useState(() => (
    window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'night'
  ))

  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-color-scheme: light)')
    if (!preference) return undefined

    const updateSystemTheme = (event) => setSystemTheme(event.matches ? 'light' : 'night')
    updateSystemTheme(preference)
    preference.addEventListener('change', updateSystemTheme)
    return () => preference.removeEventListener('change', updateSystemTheme)
  }, [])

  useEffect(() => {
    const syncVisitorTheme = (event) => {
      if (event.key !== visitorThemePreferenceKey) return
      setVisitorTheme(event.newValue === 'light' || event.newValue === 'night' ? event.newValue : null)
    }
    window.addEventListener('storage', syncVisitorTheme)
    return () => window.removeEventListener('storage', syncVisitorTheme)
  }, [])

  const defaultTheme = appearance.defaultTheme === 'system'
    ? systemTheme
    : appearance.defaultTheme === 'light' ? 'light' : 'night'
  const theme = appearance.allowThemeToggle !== false && visitorTheme
    ? visitorTheme
    : defaultTheme

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'night' : 'light'
    window.localStorage.setItem(visitorThemePreferenceKey, nextTheme)
    setVisitorTheme(nextTheme)
  }

  return { theme, toggleTheme }
}

function usePageMetadata(title, description, route = '') {
  useEffect(() => {
    document.title = title
    const descriptionTag = document.querySelector('meta[name="description"]')
    if (descriptionTag) descriptionTag.content = description
    const openGraphTitle = document.querySelector('meta[property="og:title"]')
    if (openGraphTitle) openGraphTitle.content = title
    const openGraphDescription = document.querySelector('meta[property="og:description"]')
    if (openGraphDescription) openGraphDescription.content = description
    const canonicalTag = document.querySelector('link[rel="canonical"]')
    const canonicalUrl = `${canonicalOrigin}/${route}`
    if (canonicalTag) canonicalTag.href = canonicalUrl
    const openGraphUrl = document.querySelector('meta[property="og:url"]')
    if (openGraphUrl) openGraphUrl.content = canonicalUrl

    const verification = import.meta.env.VITE_GOOGLE_SITE_VERIFICATION
    if (verification) {
      let verificationTag = document.querySelector('meta[name="google-site-verification"]')
      if (!verificationTag) {
        verificationTag = document.createElement('meta')
        verificationTag.name = 'google-site-verification'
        document.head.append(verificationTag)
      }
      verificationTag.content = verification
    }
  }, [description, route, title])
}

function SectionIntro({ id, eyebrow, title, description }) {
  return (
    <div className="section-intro">
      <p className="eyebrow">{eyebrow}</p>
      <h2 id={id}>{title}</h2>
      {description && <p className="section-description">{description}</p>}
    </div>
  )
}

function Header({
  isSubpage = false,
  theme = 'night',
  visitorTheme = theme,
  appearance = defaultWebsiteAppearance,
  onToggleTheme,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeSection, setActiveSection] = useState('home')
  const visibility = appearance.visibility || defaultWebsiteAppearance.visibility
  const visibleNavigation = navigation.filter(({ key }) => visibility[key] !== false)

  useEffect(() => {
    const sections = navigation
      .filter(({ key }) => visibility[key] !== false)
      .map(({ href }) => document.querySelector(href))
      .filter(Boolean)

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (visible) setActiveSection(visible.target.id)
      },
      { rootMargin: '-20% 0px -65% 0px', threshold: [0, 0.25, 0.5, 0.75] },
    )

    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [visibility])

  useEffect(() => {
    if (!menuOpen) return undefined

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [menuOpen])

  const closeMenu = () => setMenuOpen(false)
  const sectionLink = (href) => isSubpage ? `${baseUrl}${href}` : href
  const homeHref = resolvePageVisibility(appearance, 'home')
    ? '#home'
    : visibleNavigation[0]?.href || '#main-content'

  return (
    <header className="site-header" data-theme={theme}>
      <a className="brand" href={sectionLink(homeHref)} onClick={closeMenu} aria-label="Revolution Events home">
        <img src={asset(theme === 'light' ? 'logo2-light.png' : 'logo2.png')} alt="Revolution Events" width="184" height="58" />
      </a>

      {visibleNavigation.length > 0 && (
        <nav
          className={`primary-navigation${menuOpen ? ' is-open' : ''}`}
          id="primary-navigation"
          aria-label="Main navigation"
        >
          {visibleNavigation.map(({ label, href }) => {
            const sectionId = href.slice(1)
            return (
              <a
                key={href}
                href={sectionLink(href)}
                className={activeSection === sectionId ? 'is-active' : ''}
                aria-current={activeSection === sectionId ? 'location' : undefined}
                onClick={closeMenu}
              >
                {label}
              </a>
            )
          })}
        </nav>
      )}
      <div className="header-actions">
        {visibleNavigation.length > 0 && (
          <button
            className={`menu-toggle${menuOpen ? ' is-open' : ''}`}
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
            <span />
          </button>
        )}
        {appearance.allowThemeToggle !== false && (
          <button
            className="visitor-theme-toggle"
            type="button"
            aria-label={`Switch to ${visitorTheme === 'light' ? 'night' : 'light'} mode`}
            aria-pressed={visitorTheme === 'light'}
            title={`Switch to ${visitorTheme === 'light' ? 'night' : 'light'} mode`}
            onClick={() => {
              onToggleTheme()
              closeMenu()
            }}
          >
            <span aria-hidden="true">
              {visitorTheme === 'light' ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.2 15.7A8.5 8.5 0 0 1 8.3 3.8 8.5 8.5 0 1 0 20.2 15.7Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3.7" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
                </svg>
              )}
            </span>
          </button>
        )}
      </div>
    </header>
  )
}

function ImageSlideshow({ images, label, className }) {
  const slideshowRef = useRef(null)
  const [slider, setSlider] = useState({
    index: images.length,
    length: images.length,
    pendingIndex: null,
    transitioning: false,
  })
  const [isInView, setIsInView] = useState(false)
  const [isDocumentVisible, setIsDocumentVisible] = useState(
    typeof document === 'undefined' || document.visibilityState === 'visible',
  )
  const transitionFrame = useRef(null)
  const transitionTimeout = useRef(null)
  const externalTransitionFrame = useRef(null)
  const externalPhaseFrame = useRef(null)
  const sliderRef = useRef(slider)
  const previousImagesRef = useRef(images)
  const imageSignatureRef = useRef(images.map(slideshowIdentity).join('\u0000'))
  const [externalTransition, setExternalTransition] = useState(null)
  const imageSignature = images.map(slideshowIdentity).join('\u0000')
  const trackSlides = createTrackSlides(images)
  const trackLength = Math.max(trackSlides.length, 1)
  const slideIndex = slider.length === images.length ? slider.index : images.length
  const transitioning = slider.length === images.length && slider.transitioning
  const visibleSlide = trackSlides[slideIndex]?.logicalIndex || 0

  useLayoutEffect(() => {
    sliderRef.current = slider
  }, [slider])

  useLayoutEffect(() => {
    if (imageSignatureRef.current === imageSignature) {
      previousImagesRef.current = images
      return undefined
    }
    imageSignatureRef.current = imageSignature
    const previousImages = previousImagesRef.current
    const previousSlides = createTrackSlides(previousImages)
    const previousState = sliderRef.current
    const previousIndex = previousState.length === previousImages.length
      ? previousState.pendingIndex ?? previousState.index
      : previousImages.length
    const previousImage = previousSlides[previousIndex]?.image || previousImages[0]
    const previousKey = previousImage ? slideshowIdentity(previousImage) : ''
    const retainedIndex = images.findIndex((image) => slideshowIdentity(image) === previousKey)
    previousImagesRef.current = images

    if (retainedIndex >= 0) {
      const nextSlider = {
        index: images.length - retainedIndex,
        length: images.length,
        pendingIndex: null,
        transitioning: false,
      }
      externalTransitionFrame.current = window.requestAnimationFrame(() => {
        externalTransitionFrame.current = null
        setExternalTransition(null)
        setSlider(nextSlider)
      })
    } else {
      const nextTransition = previousImage && images[0]
        ? {
          incoming: images[0],
          outgoing: previousImage,
          targetIndex: 0,
          phase: false,
        }
        : null
      externalTransitionFrame.current = window.requestAnimationFrame(() => {
        externalTransitionFrame.current = null
        setExternalTransition(nextTransition)
        if (!nextTransition) {
          setSlider({ index: images.length, length: images.length, pendingIndex: null, transitioning: false })
        }
      })
    }

    return () => {
      if (externalTransitionFrame.current !== null) {
        window.cancelAnimationFrame(externalTransitionFrame.current)
        externalTransitionFrame.current = null
      }
      if (externalPhaseFrame.current !== null) {
        window.cancelAnimationFrame(externalPhaseFrame.current)
        externalPhaseFrame.current = null
      }
    }
  }, [imageSignature, images])

  useLayoutEffect(() => {
    if (!externalTransition || externalTransition.phase) return undefined
    externalPhaseFrame.current = window.requestAnimationFrame(() => {
      externalPhaseFrame.current = null
      setExternalTransition((current) => current && ({ ...current, phase: true }))
    })
    return () => {
      if (externalPhaseFrame.current !== null) {
        window.cancelAnimationFrame(externalPhaseFrame.current)
        externalPhaseFrame.current = null
      }
    }
  }, [externalTransition])

  useEffect(() => {
    const slideshow = slideshowRef.current
    if (!slideshow) return undefined

    const observer = new IntersectionObserver(
      ([entry]) => setIsInView(entry.isIntersecting),
      { threshold: 0.05 },
    )
    observer.observe(slideshow)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const updateVisibility = () => setIsDocumentVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', updateVisibility)
    return () => document.removeEventListener('visibilitychange', updateVisibility)
  }, [])

  useEffect(() => () => {
    window.clearTimeout(transitionTimeout.current)
    if (transitionFrame.current !== null) {
      window.cancelAnimationFrame(transitionFrame.current)
      transitionFrame.current = null
    }
  }, [images.length])

  function moveSlide(direction) {
    if (images.length < 2 || transitioning) return
    window.clearTimeout(transitionTimeout.current)
    if (transitionFrame.current !== null) {
      window.cancelAnimationFrame(transitionFrame.current)
    }
    const targetIndex = slideIndex + (direction > 0 ? -1 : 1)
    setSlider({
      index: slideIndex,
      length: images.length,
      pendingIndex: targetIndex,
      transitioning: true,
    })
    transitionFrame.current = window.requestAnimationFrame(() => {
      transitionFrame.current = null
      setSlider((current) => (
        current.pendingIndex === null
          ? current
          : { ...current, index: current.pendingIndex, pendingIndex: null }
      ))
    })
    transitionTimeout.current = window.setTimeout(() => {
      if (transitionFrame.current !== null) {
        window.cancelAnimationFrame(transitionFrame.current)
        transitionFrame.current = null
      }
      setSlider((current) => {
        const finalIndex = current.pendingIndex ?? current.index
        const isLoopClone = finalIndex === 0 || finalIndex === trackSlides.length - 1
        return {
          ...current,
          index: isLoopClone ? images.length : finalIndex,
          pendingIndex: null,
          transitioning: false,
        }
      })
    }, 1200)
  }

  function finishTransition(event) {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return
    if (externalTransition) {
      setSlider({
        index: images.length - externalTransition.targetIndex,
        length: images.length,
        pendingIndex: null,
        transitioning: false,
      })
      setExternalTransition(null)
      return
    }
    window.clearTimeout(transitionTimeout.current)
    setSlider((current) => {
      const finalIndex = current.pendingIndex ?? current.index
      const isLoopClone = finalIndex === 0 || finalIndex === trackSlides.length - 1
      return {
        ...current,
        index: isLoopClone ? images.length : finalIndex,
        pendingIndex: null,
        transitioning: false,
      }
    })
  }

  const moveSlideRef = useRef(moveSlide)
  useEffect(() => {
    moveSlideRef.current = moveSlide
  })

  useEffect(() => {
    if (
      images.length < 2
      || !isInView
      || !isDocumentVisible
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) return undefined

    const timer = window.setInterval(() => {
      moveSlideRef.current(1)
    }, 6500)
    return () => window.clearInterval(timer)
  }, [images.length, isDocumentVisible, isInView])

  return (
    <div
      className={`image-slideshow ${className}`}
      ref={slideshowRef}
      role="group"
      aria-label={label}
    >
      <div
        className={`image-slideshow-track${externalTransition?.phase || transitioning ? ' is-transitioning' : ''}`}
        style={{
          width: externalTransition ? '200%' : `${trackLength * 100}%`,
          transform: externalTransition
            ? (externalTransition.phase ? 'translateX(0)' : 'translateX(-50%)')
            : `translateX(-${slideIndex * (100 / trackLength)}%)`,
        }}
        onTransitionEnd={finishTransition}
      >
        {(externalTransition
          ? [
            { image: externalTransition.incoming, logicalIndex: externalTransition.targetIndex, key: 'incoming' },
            { image: externalTransition.outgoing, logicalIndex: -1, key: 'outgoing' },
          ]
          : trackSlides
        ).map(({ image, logicalIndex, key }, index) => (
          <div
            className="image-slideshow-slide"
            key={key}
            style={{ flexBasis: `${externalTransition ? 50 : 100 / trackSlides.length}%` }}
          >
            <img
              src={asset(image.url)}
              alt=""
              aria-hidden="true"
              fetchPriority={externalTransition && index === 0 ? 'high' : undefined}
              loading={externalTransition || logicalIndex === visibleSlide ? 'eager' : 'lazy'}
              width="1920"
              height="1080"
            />
          </div>
        ))}
      </div>
      {images.length > 1 && (
        <div className="image-slideshow-controls">
          <button
            type="button"
            aria-label={`Previous ${label} image`}
            onClick={() => moveSlide(-1)}
            disabled={transitioning}
          >
            <span aria-hidden="true">←</span>
          </button>
          <span aria-hidden="true">{visibleSlide + 1} / {images.length}</span>
          <button
            type="button"
            aria-label={`Next ${label} image`}
            onClick={() => moveSlide(1)}
            disabled={transitioning}
          >
            <span aria-hidden="true">→</span>
          </button>
        </div>
      )}
    </div>
  )
}

function nextNewYearCountdown(endDate) {
  const now = Date.now()
  const year = Number(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
  }).format(new Date()))
  const tanzaniaOffset = 3 * 60 * 60 * 1000
  const target = Date.UTC(year + 1, 0, 1) - tanzaniaOffset
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number)
  const endExclusive = Date.UTC(endYear, endMonth - 1, endDay + 1) - tanzaniaOffset
  if (now >= target || target > endExclusive) return null
  const minutesLeft = Math.floor((target - now) / 60000)
  return {
    days: Math.floor(minutesLeft / 1440),
    hours: Math.floor((minutesLeft % 1440) / 60),
    minutes: minutesLeft % 60,
  }
}

function NewYearCountdown({ endDate }) {
  const [remaining, setRemaining] = useState(() => nextNewYearCountdown(endDate))

  useEffect(() => {
    const update = () => setRemaining(nextNewYearCountdown(endDate))
    const timer = window.setInterval(update, 60000)
    return () => window.clearInterval(timer)
  }, [endDate])

  if (!remaining) return null
  return (
    <p className="seasonal-countdown" role="timer" aria-label="Time remaining until New Year">
      New Year in {remaining.days}d {remaining.hours}h {remaining.minutes}m
    </p>
  )
}

function Hero({ images, theme, seasonalExperience, visibility }) {
  const defaultImages = [
    { id: 'hero-festival', url: asset('stadium-festival-night.jpg') },
    { id: 'hero-led', url: asset('high-definition-led-screens.jpg') },
  ]
  const slides = images.length ? images : defaultImages

  return (
    <section
      className="hero-section"
      id="home"
      aria-labelledby="hero-title"
      data-theme={theme}
      data-occasion={seasonalExperience?.type}
    >
      <ImageSlideshow images={slides} label="Homepage" className="hero-image" />
      {seasonalExperience && seasonalExperience.animation !== 'none' && (
        <SeasonalDecorations animation={seasonalExperience.animation} />
      )}
      <div className="hero-content">
        {seasonalExperience && (
          <p className="seasonal-greeting" role="status">
            {seasonalExperience.greeting || seasonalExperience.title}
          </p>
        )}
        <p className="eyebrow hero-eyebrow">Revolution Events · Tanzania</p>
        <h1 id="hero-title">
          Beyond events.
          <br />
          We engineer <span>experiences.</span>
        </h1>
        <p className="hero-copy">
          We design, produce and deliver extraordinary experiences for brands,
          corporations and institutions across Tanzania and beyond.
        </p>
        {(visibility.contact || visibility.work) && (
          <div className="hero-actions">
            {visibility.contact && (
              <a className="button button-primary" href="#contact">
                Start a project <span aria-hidden="true">↗</span>
              </a>
            )}
            {visibility.work && (
              <a className="button button-outline" href="#work">
                Explore our work <span aria-hidden="true">↓</span>
              </a>
            )}
          </div>
        )}
        {seasonalExperience?.showCountdown && seasonalExperience.type === 'new-year' && (
          <NewYearCountdown endDate={seasonalExperience.endDate} />
        )}
      </div>
      <p className="hero-caption">Creative production · Visual technology · Live experiences</p>
      {visibility.about && (
        <a className="hero-scroll" href="#about" aria-label="Scroll to About">
          <span />
        </a>
      )}
    </section>
  )
}

function About({ theme, showServices }) {
  return (
    <section className="about-section section-pad" id="about" data-theme={theme}>
      <div className="page-shell about-layout">
        <div className="about-statement">
          <p className="eyebrow">The Revolution difference</p>
          <h2>More than events. We engineer experiences.</h2>
        </div>
        <div className="about-copy">
          <p>
            Two decades of innovation. Endless possibilities. From state of the art
            LED screens and immersive projection mapping to spectacular fireworks,
            live concerts, and luxury corporate galas, we engineer experiences that
            leave a lasting impression.
          </p>
          <p className="about-quote">Creative thinking. Technical precision.</p>
          {showServices && (
            <a className="text-link" href="#services">
              Discover what we do <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
      </div>
      <div className="about-pillars page-shell" aria-label="Our approach">
        {[
          ['01', 'Precision in Every Detail', 'From concept to execution, we deliver meticulous planning, seamless logistics and exceptional attention to detail.'],
          ['02', 'Advanced LED Screen Solutions', 'High-resolution LED displays and dynamic visual technology that transform spaces and elevate audience experiences.'],
          ['03', 'Spectacular Visual Experiences', 'From professional pyrotechnics and fireworks to immersive projection mapping and innovative stage design, we bring creativity to life.'],
          ['04', 'Excellence in Execution', 'Reliable, timely and seamless event delivery, backed by technical expertise and a commitment to safety.'],
          ['05', 'Trusted by Industry Leaders', 'The preferred event production partner for leading brands, government institutions and international organisations.'],
          ['06', 'Over 20 Years of Excellence', 'Pioneering large-scale and premium event experiences across Tanzania and beyond for over two decades.'],
        ].map(([number, title, description]) => (
          <article className="pillar-item" key={number}>
            <span className="pillar-number">{number}</span>
            <div>
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function Services({ services, theme }) {
  return (
    <section className="services-section section-pad" id="services" data-theme={theme}>
      <div className="page-shell">
        <SectionIntro
          eyebrow="What we do"
          title="Our expertise"
          description="Five specialised disciplines. One commitment to excellence. From advanced LED screen solutions to spectacular visual effects and immersive event production, we engineer extraordinary experiences across Tanzania and beyond."
        />
        <div className="service-grid">
          {orderServices(services).map((service, index) => (
            <article className="service-card" key={service.id || service.number || service.title}>
              <div className="service-image">
                {service.image && (
                  <img
                    src={asset(service.image)}
                    alt={service.alt || ''}
                    loading="lazy"
                    width="760"
                    height="520"
                  />
                )}
                <span className="service-number">{String(index + 1).padStart(2, '0')}</span>
              </div>
              <div className="service-content">
                <h3>{service.title}</h3>
                <p>{service.description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Technology({ services, images, theme, showWork }) {
  const ledService = services.find((service) => /led|av/i.test(service.title))
  const ledServiceImages = ledService?.image
    ? [{
      id: ledService.id || 'led-service',
      url: ledService.image,
      alt: ledService.alt,
    }]
    : [{
      id: 'default-led-service',
      url: 'high-definition-led-screens.jpg',
      alt: 'LED screen installation',
    }]
  const allImages = [
    ...ledServiceImages,
    ...images,
  ]
  const seenImageUrls = new Set()
  const slides = allImages.filter((image) => {
    if (!image.url || seenImageUrls.has(image.url)) return false
    seenImageUrls.add(image.url)
    return true
  })

  return (
    <section className="technology-section" id="led-av" data-theme={theme}>
      <ImageSlideshow images={slides} label="LED and AV" className="technology-image" />
      <div className="technology-content">
        <p className="eyebrow">LED &amp; visual technology</p>
        <h2>When the screen becomes the experience.</h2>
        <p>
          Visual technology works best when it belongs to the story. We bring
          LED display and event visuals into the wider creative and production
          plan.
        </p>
        <p className="technology-note">
          Equipment specifications and availability are confirmed for each brief.
        </p>
        {showWork && (
          <a className="text-link" href="#work">Explore our gallery <span aria-hidden="true">↗</span></a>
        )}
      </div>
    </section>
  )
}

function Work({ images, theme }) {
  const [filter, setFilter] = useState('all')
  const shownImages = images.filter((image) => filter === 'all' || image.category === filter)

  return (
    <section className="work-section section-pad" id="work" data-theme={theme}>
      <div className="page-shell">
        <SectionIntro
          eyebrow="Our work"
          title="Made for the moment."
          description="Browse moments from our events and productions, organized by category."
        />
        <div className="work-filters" role="group" aria-label="Filter work by category">
          {filters.map(({ label, value }) => (
            <button
              className={filter === value ? 'filter-button is-selected' : 'filter-button'}
              type="button"
              key={value}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {shownImages.length ? (
          <div className="work-grid" aria-live="polite">
            {shownImages.map((image) => (
              <figure className="work-card" key={image.id}>
                <div className="work-image">
                  <img
                    src={asset(image.url)}
                    alt={image.altText || image.caption || ''}
                    loading="lazy"
                    width="900"
                    height="650"
                  />
                </div>
                {image.caption && <figcaption className="work-caption">{image.caption}</figcaption>}
              </figure>
            ))}
          </div>
        ) : (
          <p className="gallery-empty" role="status">
            {images.length ? 'No photos in this category yet.' : 'Gallery photos will appear here as they are uploaded.'}
          </p>
        )}
      </div>
    </section>
  )
}

function ClientMarks({ clients, theme }) {
  const [clientPage, setClientPage] = useState(0)
  const [isCarouselPaused, setIsCarouselPaused] = useState(false)
  const [isDocumentVisible, setIsDocumentVisible] = useState(() => (
    typeof document === 'undefined' || !document.hidden
  ))
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ))
  const [clientsPerPage, setClientsPerPage] = useState(() => {
    if (typeof window === 'undefined') return 12
    if (window.innerWidth >= 1080) return 12
    if (window.innerWidth >= 760) return 6
    return 4
  })
  const dragStart = useRef(null)
  const clientPages = []

  for (let index = 0; index < clients.length; index += clientsPerPage) {
    clientPages.push(clients.slice(index, index + clientsPerPage))
  }

  const pageCount = Math.max(clientPages.length, 1)
  const activePage = Math.min(clientPage, pageCount - 1)

  useEffect(() => {
    const updatePageSize = () => {
      const nextSize = window.innerWidth >= 1080 ? 12 : window.innerWidth >= 760 ? 6 : 4
      setClientsPerPage((currentSize) => (
        currentSize === nextSize ? currentSize : nextSize
      ))
      setClientPage((currentPage) => {
        const nextPageCount = Math.max(Math.ceil(clients.length / nextSize), 1)
        return Math.min(currentPage, nextPageCount - 1)
      })
    }
    window.addEventListener('resize', updatePageSize)
    return () => window.removeEventListener('resize', updatePageSize)
  }, [clients.length])

  useEffect(() => {
    const updateDocumentVisibility = () => setIsDocumentVisible(!document.hidden)
    document.addEventListener('visibilitychange', updateDocumentVisibility)
    return () => document.removeEventListener('visibilitychange', updateDocumentVisibility)
  }, [])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updateMotionPreference = () => setPrefersReducedMotion(motionPreference.matches)
    updateMotionPreference()
    motionPreference.addEventListener?.('change', updateMotionPreference)
    return () => motionPreference.removeEventListener?.('change', updateMotionPreference)
  }, [])

  useEffect(() => {
    if (
      pageCount <= 1
      || isCarouselPaused
      || !isDocumentVisible
      || prefersReducedMotion
    ) return undefined

    const interval = window.setInterval(() => {
      setClientPage((currentPage) => (currentPage + 1) % pageCount)
    }, 5000)

    return () => window.clearInterval(interval)
  }, [pageCount, isCarouselPaused, isDocumentVisible, prefersReducedMotion])

  function moveClientPage(direction) {
    setClientPage((currentPage) => (
      (currentPage + direction + pageCount) % pageCount
    ))
  }

  const visibleDotPages = pageCount <= 7
    ? clientPages.map((_, pageIndex) => pageIndex)
    : Array.from({ length: 7 }, (_, offset) => {
      const start = Math.max(0, Math.min(activePage - 3, pageCount - 7))
      return start + offset
    })

  return (
    <section
      className="client-section section-pad"
      data-theme={theme}
      aria-labelledby="client-title"
    >
      <div className="page-shell">
        <div className="client-heading">
          <p className="eyebrow">Our clientele</p>
          <h2 id="client-title">Trusted by the <span>best</span></h2>
          <p>
            Tanzania's leading brands and international organisations trust Revolution Events
            to deliver the extraordinary.
          </p>
        </div>
        <div
          className="client-carousel"
          aria-label="Revolution Events client logos"
          aria-live="polite"
          tabIndex={0}
          onPointerEnter={() => setIsCarouselPaused(true)}
          onPointerLeave={() => setIsCarouselPaused(false)}
          onFocusCapture={() => setIsCarouselPaused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setIsCarouselPaused(false)
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') moveClientPage(-1)
            if (event.key === 'ArrowRight') moveClientPage(1)
          }}
          onPointerDown={(event) => {
            if (event.isPrimary) {
              dragStart.current = { x: event.clientX, pointerId: event.pointerId }
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }
          }}
          onPointerUp={(event) => {
            if (!dragStart.current || dragStart.current.pointerId !== event.pointerId) return
            const distance = event.clientX - dragStart.current.x
            dragStart.current = null
            if (Math.abs(distance) > 40) moveClientPage(distance > 0 ? -1 : 1)
          }}
          onPointerCancel={() => { dragStart.current = null }}
          onWheel={(event) => {
            if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && Math.abs(event.deltaX) > 10) {
              moveClientPage(event.deltaX < 0 ? -1 : 1)
            }
          }}
        >
          <div
            className="client-carousel-track"
            style={{ transform: `translateX(-${activePage * 100}%)` }}
          >
            {clientPages.map((pageClients, pageIndex) => (
              <div
                className="client-page"
                key={`client-page-${pageIndex}`}
                aria-hidden={pageIndex !== activePage}
              >
                <div className="client-grid" role="list">
                  {pageClients.map((client) => (
                    <div className="client-mark" role="listitem" key={client.id || client.name}>
                      {client.image
                        ? <img src={asset(client.image)} alt={client.alt || client.name} loading="lazy" />
                        : <span>{client.name || client.title}</span>}
                      <span className="client-name">{client.name || client.title}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {pageCount > 1 && (
          <div className="client-carousel-controls">
            <button type="button" aria-label="Previous client logos" onClick={() => moveClientPage(-1)}>
              <span aria-hidden="true">←</span>
            </button>
            <div className="client-carousel-dots" role="group" aria-label="Choose client logo page">
              {visibleDotPages.map((pageIndex) => (
                <button
                  type="button"
                  key={`client-dot-${pageIndex}`}
                  className={pageIndex === activePage ? 'is-active' : ''}
                  aria-label={`Show client logos page ${pageIndex + 1}`}
                  aria-current={pageIndex === activePage ? 'page' : undefined}
                  onClick={() => setClientPage(pageIndex)}
                >
                  <span aria-hidden="true" />
                </button>
              ))}
            </div>
            <button type="button" aria-label="Next client logos" onClick={() => moveClientPage(1)}>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

function Insights({ posts, theme }) {
  return (
    <section className="insights-section section-pad" id="insights" data-theme={theme}>
      <div className="page-shell insights-layout">
        <div>
          <p className="eyebrow">Insights</p>
          <h2>Notes from the world of live experiences.</h2>
        </div>
        {posts.length ? (
          <div className="insights-cards">
            {posts.map((post) => (
              <article className="insight-card" key={post.id}>
                {post.image && <img src={asset(post.image)} alt={post.alt || ''} loading="lazy" />}
                <p className="eyebrow">{post.publishedAt || post.category || 'News'}</p>
                <h3>{post.title}</h3>
                {post.excerpt && <p>{post.excerpt}</p>}
                {post.body && <p>{post.body}</p>}
              </article>
            ))}
          </div>
        ) : (
          <p>
            There are no approved articles to publish yet. Company news and
            stories can be added when editorial content is available.
          </p>
        )}
      </div>
    </section>
  )
}

function Contact({ services, theme }) {
  const [mailNotice, setMailNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const formData = new FormData(form)
    setSubmitting(true)
    setMailNotice('')
    try {
      const bootstrapResponse = await apiFetch('/public/bootstrap')
      if (!bootstrapResponse.ok) throw new Error('The enquiry service is not ready. Refresh the page and try again.')
      const bootstrap = await bootstrapResponse.json()
      const response = await apiFetch('/public/enquiries', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': bootstrap.csrfToken,
        },
        body: JSON.stringify({
          name: formData.get('name'),
          company: formData.get('company'),
          email: formData.get('email'),
          phone: formData.get('phone'),
          eventType: formData.get('eventType'),
          eventDate: formData.get('eventDate'),
          location: formData.get('location'),
          attendance: formData.get('attendance'),
          services: formData.getAll('services'),
          budget: formData.get('budget'),
          description: formData.get('description'),
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'The enquiry could not be submitted.')
      const emailNotice = result.notificationStatus === 'not-configured'
        ? ' Email notifications are not configured; the team can view it in the admin dashboard.'
        : result.notificationStatus === 'failed'
          ? ' The enquiry is stored, but its email notification could not be sent.'
          : ''
      setMailNotice(`${result.message}${emailNotice}`)
      form.reset()
    } catch (error) {
      console.error('Enquiry submission failed:', error)
      setMailNotice(error.message || 'The enquiry could not be submitted. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="contact-section section-pad" id="contact" data-theme={theme}>
      <div className="page-shell contact-layout">
        <div className="contact-copy">
          <p className="eyebrow">Start a project</p>
          <h2>Have a big idea? Let’s build it.</h2>
          <p>
            Tell us what you are planning. Share the brief and we can continue
            the conversation directly.
          </p>
          <div className="contact-details">
            <a href="mailto:revolutioneventstzltd@gmail.com">revolutioneventstzltd@gmail.com</a>
            <a href="tel:+255699846887">+255 699 846 887</a>
            <a href="tel:+255760838487">+255 760 838 487</a>
            <span>Dar es Salaam, Tanzania</span>
          </div>
        </div>

        <form className="enquiry-form" onSubmit={handleSubmit}>
          <div className="form-heading">
            <p className="eyebrow">Project enquiry</p>
            <h3>Tell us about your event</h3>
          </div>
          <div className="form-grid">
            <label>
              Full name <span aria-hidden="true">*</span>
              <input name="name" autoComplete="name" required />
            </label>
            <label>
              Company or organization
              <input name="company" autoComplete="organization" />
            </label>
            <label>
              Email address <span aria-hidden="true">*</span>
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Phone or WhatsApp
              <input name="phone" type="tel" autoComplete="tel" />
            </label>
            <label>
              Event type
              <input name="eventType" />
            </label>
            <label>
              Event date
              <input name="eventDate" type="date" />
            </label>
            <label>
              Event location
              <input name="location" autoComplete="address-level2" />
            </label>
            <label>
              Expected attendance
              <input name="attendance" type="number" min="1" inputMode="numeric" />
            </label>
            <fieldset className="service-options">
              <legend>Services you are interested in</legend>
              {orderServices(services).map((service) => (
                <label key={service.id || service.number || service.title}>
                  <input type="checkbox" name="services" value={service.title} />
                  <span>{service.title}</span>
                </label>
              ))}
            </fieldset>
            <label>
              Estimated budget (optional)
              <input name="budget" />
            </label>
            <label className="form-full">
              Project description <span aria-hidden="true">*</span>
              <textarea name="description" rows="5" required />
            </label>
          </div>
          <button className="button button-primary form-submit" type="submit" disabled={submitting}>
            {submitting ? 'Sending enquiry…' : 'Send enquiry'} <span aria-hidden="true">↗</span>
          </button>
          <p className="form-disclaimer">
            Your enquiry is stored for the Revolution Events team to review.
          </p>
          <p className="form-status" role="status" aria-live="polite">{mailNotice}</p>
        </form>
      </div>
    </section>
  )
}

function Footer({
  isSubpage = false,
  theme = 'night',
  appearance = defaultWebsiteAppearance,
}) {
  const sectionLink = (href) => isSubpage ? `${baseUrl}${href}` : href
  const visibleNavigation = navigation.filter(({ key }) => resolvePageVisibility(appearance, key))
  const homeHref = resolvePageVisibility(appearance, 'home')
    ? '#home'
    : visibleNavigation[0]?.href || '#main-content'

  return (
    <footer className="site-footer" data-theme={theme}>
      <div className="page-shell footer-main">
        <div className="footer-brand">
          <a className="brand" href={sectionLink(homeHref)} aria-label="Revolution Events home">
            <img src={asset(theme === 'light' ? 'logo2-light.png' : 'logo2.png')} alt="Revolution Events" width="184" height="58" />
          </a>
          <p>Beyond events. We engineer experiences.</p>
        </div>
        {(visibleNavigation.length > 0) && (
          <div className="footer-links">
            <p className="eyebrow">Explore</p>
            {visibleNavigation.map(({ label, href }) => (
              <a href={sectionLink(href)} key={href}>{label}</a>
            ))}
            <a href={`${baseUrl}privacy`}>Privacy policy</a>
          </div>
        )}
        {resolvePageVisibility(appearance, 'contact') && (
          <div className="footer-contact">
            <p className="eyebrow">Contact</p>
            <a href="mailto:revolutioneventstzltd@gmail.com">revolutioneventstzltd@gmail.com</a>
            <a href="tel:+255699846887">+255 699 846 887</a>
            <a href="tel:+255760838487">+255 760 838 487</a>
            <span>Dar es Salaam, Tanzania</span>
          </div>
        )}
      </div>
      <div className="footer-bottom">
        <div className="page-shell">
          <span>© {new Date().getFullYear()} Revolution Events Ltd.</span>
          <a href={sectionLink(homeHref)}>Back to top ↑</a>
        </div>
      </div>
    </footer>
  )
}

function Testimonials({ testimonials, theme }) {
  if (!testimonials.length) return null
  return (
    <section className="testimonials-section section-pad" aria-labelledby="testimonials-title" data-theme={theme}>
      <div className="page-shell">
        <SectionIntro id="testimonials-title" eyebrow="Client voices" title="Experiences, in their words." />
        <div className="testimonial-grid">
          {testimonials.map((item) => (
            <figure className="testimonial-card" key={item.id}>
              <blockquote>{item.quote || item.description}</blockquote>
              <figcaption>
                <strong>{item.person || item.title}</strong>
                {item.organization && <span>{item.organization}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function App() {
  const basePath = baseUrl === '/' ? '' : baseUrl.replace(/\/+$/, '')
  const path = window.location.pathname.slice(basePath.length).replace(/^\/+|\/+$/g, '')
  if (path === 'admin') return <AdminApp />
  if (path === 'privacy') return <PrivacyPage />

  return <PublicWebsite />
}

function PrivacyPage() {
  const appearance = useWebsiteAppearance()
  const { theme: visitorTheme, toggleTheme } = useVisitorTheme(appearance)
  const themeAppearance = { ...appearance, defaultTheme: visitorTheme }
  const theme = resolvePageTheme(themeAppearance, 'privacy')
  usePageMetadata(
    'Privacy Policy | Revolution Events',
    'How Revolution Events handles information submitted through the website.',
    'privacy',
  )

  return (
    <div className="public-site" data-theme={visitorTheme}>
      <Header
        isSubpage
        theme={theme}
        visitorTheme={visitorTheme}
        appearance={themeAppearance}
        onToggleTheme={toggleTheme}
      />
      <main className="legal-page section-pad" data-theme={theme}>
        <div className="page-shell legal-content">
          <p className="eyebrow">Privacy</p>
          <h1>Privacy policy</h1>
          <h2>Information we collect</h2>
          <p>
            If you submit an event enquiry, we collect the details you provide, such as your name,
            company or organization, email address, telephone number, event type, event date and
            location, expected attendance, selected services, budget and project description.
            Please do not include sensitive personal information in the enquiry form.
          </p>
          <h2>How we use it</h2>
          <p>
            We use enquiry details to respond to your request, assess and plan a proposed event,
            and communicate with you about that work. Enquiries are stored in the website content
            system for authorized Revolution Events administrators to review.
          </p>
          <h2>Storage and sharing</h2>
          <p>
            The website is configured to store enquiries on its application server. Email
            notifications are currently disabled. If email notifications or other service
            providers are enabled later, relevant information may be processed by those providers
            to deliver the service. The production hosting provider and hosting location have not
            yet been selected.
          </p>
          <h2>Cookies and external services</h2>
          <p>
            The public site does not use advertising or analytics cookies. The enquiry form uses a
            necessary session cookie to protect submissions. Google Fonts may receive technical
            information, such as your IP address and browser details, when your browser requests
            the site fonts.
          </p>
          <h2>Retention and your choices</h2>
          <p>
            Enquiries are not automatically deleted by the website. Authorized administrators can
            delete them, but a formal retention period must be set by Revolution Events before
            production launch. To ask about, correct or request deletion of information you have
            submitted, contact us using the details below.
          </p>
          <h2>Contact</h2>
          <p>
            For privacy questions, email <a href="mailto:revolutioneventstzltd@gmail.com">
              revolutioneventstzltd@gmail.com
            </a>.
          </p>
        </div>
      </main>
      <Footer isSubpage theme={theme} appearance={themeAppearance} />
    </div>
  )
}

function PublicWebsite() {
  const appearance = useWebsiteAppearance()
  const { theme: visitorTheme, toggleTheme } = useVisitorTheme(appearance)
  const themeAppearance = { ...appearance, defaultTheme: visitorTheme }
  const visibility = appearance.visibility || defaultWebsiteAppearance.visibility
  const homeTheme = resolvePageTheme(themeAppearance, 'home')
  usePageMetadata(
    'Revolution Events — We Engineer Experiences',
    'Revolution Events designs, produces and delivers extraordinary experiences for brands, corporations and institutions across Tanzania and beyond.',
  )
  const [content, setContent] = useState({
    services: defaultServices,
    clients: defaultClients,
    galleryImages: [],
    heroImages: [],
    ledAvImages: [],
    seasonalExperience: null,
    posts: [],
    testimonials: [],
  })
  const [connectionState, setConnectionState] = useState('loading')

  useEffect(() => {
    let active = true
    apiFetch('/public/content', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load published website content.')
        return response.json()
      })
      .then((publishedContent) => {
        if (!active) return
        setContent({
          services: publishedContent.services,
          clients: publishedContent.clients,
          galleryImages: publishedContent.galleryImages || [],
          heroImages: publishedContent.heroImages || [],
          ledAvImages: publishedContent.ledAvImages || [],
          seasonalExperience: publishedContent.seasonalExperience || null,
          posts: publishedContent.posts,
          testimonials: publishedContent.testimonials,
        })
        setConnectionState('connected')
      })
      .catch((error) => {
        if (!active) return
        console.error('Published content could not be loaded:', error)
        setConnectionState('offline')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    const refreshSeasonalExperience = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const response = await apiFetch('/public/seasonal', { cache: 'no-store' })
        if (!response.ok) throw new Error('Could not refresh the seasonal experience.')
        const result = await response.json()
        if (active) {
          setContent((current) => ({
            ...current,
            heroImages: result.heroImages,
            seasonalExperience: result.seasonalExperience,
          }))
        }
      } catch (error) {
        console.error('Seasonal experience could not be refreshed:', error)
      }
    }
    const timer = window.setInterval(refreshSeasonalExperience, 60000)
    const handleSeasonalUpdate = (event) => {
      if (event.key === websiteAppearanceUpdateKey) refreshSeasonalExperience()
    }
    window.addEventListener('focus', refreshSeasonalExperience)
    document.addEventListener('visibilitychange', refreshSeasonalExperience)
    window.addEventListener('storage', handleSeasonalUpdate)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshSeasonalExperience)
      document.removeEventListener('visibilitychange', refreshSeasonalExperience)
      window.removeEventListener('storage', handleSeasonalUpdate)
    }
  }, [])

  return (
    <div className="public-site" data-theme={visitorTheme}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header
        theme={homeTheme}
        visitorTheme={visitorTheme}
        appearance={themeAppearance}
        onToggleTheme={toggleTheme}
      />
      {connectionState === 'offline' && (
        <p className="content-connectivity-note" role="status">
          The live content service is unavailable. The bundled website content is shown instead.
        </p>
      )}
      <main id="main-content" data-theme={homeTheme}>
        {resolvePageVisibility(appearance, 'home') && (
          <Hero
            images={content.heroImages}
            theme={resolvePageTheme(themeAppearance, 'home')}
            seasonalExperience={content.seasonalExperience}
            visibility={visibility}
          />
        )}
        {resolvePageVisibility(appearance, 'about') && (
          <About
            theme={resolvePageTheme(themeAppearance, 'about', homeTheme)}
            showServices={resolvePageVisibility(appearance, 'services')}
          />
        )}
        {resolvePageVisibility(appearance, 'services') && (
          <Services services={content.services} theme={resolvePageTheme(themeAppearance, 'services', homeTheme)} />
        )}
        {resolvePageVisibility(appearance, 'ledAv') && (
          <Technology
            services={content.services}
            images={content.ledAvImages}
            theme={resolvePageTheme(themeAppearance, 'ledAv', homeTheme)}
            showWork={resolvePageVisibility(appearance, 'work')}
          />
        )}
        {resolvePageVisibility(appearance, 'work') && (
          <Work images={content.galleryImages} theme={resolvePageTheme(themeAppearance, 'work', homeTheme)} />
        )}
        <ClientMarks clients={content.clients} theme={resolvePageTheme(themeAppearance, 'clients', homeTheme)} />
        <Testimonials
          testimonials={content.testimonials}
          theme={resolvePageTheme(themeAppearance, 'testimonials', homeTheme)}
        />
        {resolvePageVisibility(appearance, 'insights') && (
          <Insights posts={content.posts} theme={resolvePageTheme(themeAppearance, 'insights', homeTheme)} />
        )}
        {resolvePageVisibility(appearance, 'contact') && (
          <Contact services={content.services} theme={resolvePageTheme(themeAppearance, 'contact', homeTheme)} />
        )}
      </main>
      <Footer theme={homeTheme} appearance={themeAppearance} />
    </div>
  )
}
