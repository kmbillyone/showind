import type { Language } from '../lib/i18n'
import { translate } from '../lib/i18n'
import { formatBuildStamp } from '../lib/buildInfo'
import { ABOUT_CONTENT } from '../content/about'

const LAB_URL = 'https://littleai.space'

/**
 * What this site is, as the body of the About ShoWIND 風報 topic.
 *
 * The copy lives in `content/about.ts` beside the layer articles: it is a page of prose with
 * its own headings, not a caption on a control. The build stamp stays here because it is a
 * fact about the running site rather than part of that description -- it answers "is this
 * build current".
 *
 * The old version opened with an icon and an eyebrow, which on a page that already has a
 * dialog title said "About" twice before the reader reached a sentence. It is gone; the
 * heading below is the page.
 */
export const AboutBody = ({ language }: { language: Language }) => {
  const t = (key: string) => translate(language, key)
  const content = ABOUT_CONTENT[language]
  const stamp = formatBuildStamp(language)
  const labAt = content.intro.indexOf(content.labName)
  const intro =
    labAt === -1 ? (
      content.intro
    ) : (
      <>
        {content.intro.slice(0, labAt)}
        <a
          className="about-lab-link"
          href={LAB_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {content.labName}
        </a>
        {content.intro.slice(labAt + content.labName.length)}
      </>
    )
  return (
    <>
      <h2>{content.title}</h2>
      <p className="article-body">{intro}</p>
      <h3 className="about-section-heading">{content.featuresHeading}</h3>
      {content.features.map((feature) => (
        <section className="about-feature" key={feature.heading}>
          <h4 className="about-feature-heading">{feature.heading}</h4>
          <p className="article-body">{feature.body}</p>
        </section>
      ))}
      {/*
        Contact, directly above the credits: a reader who has reached the end of the
        page is the one who has an opinion about it. The address is a mailto link so
        the sentence is actionable rather than a line to retype.
      */}
      <h3 className="about-section-heading">{content.contactHeading}</h3>
      <p className="article-body about-contact">
        {content.contactBody}
        <br />
        <a
          className="about-contact-email"
          href={`mailto:${content.contactEmail}`}
        >
          {content.contactEmail}
        </a>
      </p>
      {/*
        The basemap credits. They used to be a MapLibre control in the map's corner,
        where on a phone they sat under the timeline's wash; the About page is where a
        reader asks what the site is made of, so the providers and their licences live
        here instead.
      */}
      <h3 className="about-section-heading">{content.creditsHeading}</h3>
      <ul className="about-credits">
        {content.credits.map((credit) => (
          <li key={credit.name}>
            <a href={credit.url} target="_blank" rel="noopener noreferrer">
              {credit.name}
            </a>
            {' — '}
            {credit.detail}
          </li>
        ))}
      </ul>
      {/*
        The HKO conditions require the full disclaimer to be reproduced, but it is
        several paragraphs of legal text. It lives at the footer of About, collapsed,
        so the page stays readable and the notice is still one click away.
      */}
      <details className="about-disclaimer">
        <summary>{content.disclaimerHeading}</summary>
        <p className="about-disclaimer-body">{content.disclaimerBody}</p>
      </details>
      {stamp ? (
        <dl className="info-system">
          <div className="info-system-row">
            <dt>{t('info.system.version')}</dt>
            <dd>{stamp}</dd>
          </div>
        </dl>
      ) : null}
    </>
  )
}
