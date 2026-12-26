import { Check, ChevronDown, CircleCheck, CircleHelp, CircleAlert, Info } from 'lucide-react';

const levels = {
  likely: { label: 'Likely complete', Icon: CircleCheck },
  uncertain: { label: 'Completeness uncertain', Icon: CircleHelp },
  incomplete: { label: 'Likely incomplete', Icon: CircleAlert }
};

function explanation(r) {
  switch (r.reason) {
    case 'sample': return 'This copy appears to be a sample.';
    case 'missingFile': return 'A listed section is missing or empty.';
    case 'coverage': return 'Expected sections of this book are missing.';
    case 'chapterGap': return 'Chapter ' + r.chapters.gap + ' appears to be missing.';
    case 'pages': return 'There’s a gap in the page numbers.';
    case 'ending': return 'The last paragraph may be cut short.';
    case 'links': return 'Some links inside the book didn’t work.';
    case 'assets': return 'Some supporting files are missing.';
    case 'chapters': return 'We couldn’t verify the chapter sequence.';
    case 'limited': return 'Too few clues to confirm the full text.';
    default: return [
      r.chapters.count > 1 && r.chapters.count + ' chapters',
      'About ' + (Math.round(r.words / 1000) * 1000).toLocaleString('en-US') + ' words'
    ].filter(Boolean).join(' · ');
  }
}

function Finding({ good, children }) {
  const Icon = good ? Check : Info;
  return <li><Icon size={16} aria-hidden="true" />{children}</li>;
}

function Findings({ report: r }) {
  const { chapters, pages } = r;
  const extras = [r.intro && 'introduction', r.postscript && 'postscript',
    r.acknowledgments && 'acknowledgments', r.reading && 'further reading'].filter(Boolean);
  return (
    <div className="bl-check-facts">
      <ul>
        <Finding good={!r.missingAssets}>{r.missingAssets
          ? 'Some resources listed in the book are absent.'
          : 'All ' + r.files + ' files passed the integrity check.'}</Finding>
        <Finding good={r.links && !r.brokenLinks}>{r.brokenLinks
          ? 'Some navigation links couldn’t be verified.'
          : r.links === 1 ? 'The contents link works.'
          : r.links ? 'All ' + r.links + ' contents links work.'
            : 'No contents links to check.'}</Finding>
        {chapters.count > 1 && <Finding good={r.ordered}>{r.ordered
          ? 'Chapters 1–' + chapters.last + ' are in order.'
          : 'Chapter numbering couldn’t be confirmed.'}</Finding>}
        {pages.count > 1 && <Finding good={!pages.gap}>{pages.gap
          ? 'Page numbering skips ' + pages.gap + '.'
          : 'Page markers ' + pages.first + '–' + pages.last + ' are present.'}</Finding>}
        {extras.length > 0 && <Finding good>{'Includes ' + new Intl.ListFormat('en').format(extras) + '.'}</Finding>}
        {r.endsCleanly !== null && <Finding good={r.endsCleanly}>{r.endsCleanly
          ? 'The last paragraph ends with punctuation.'
          : 'The ending may stop mid-sentence.'}</Finding>}
        {r.level !== 'likely' && <Finding>{'About ' + r.words.toLocaleString('en-US') + ' words of main text.'}</Finding>}
      </ul>
      <p>These checks can spot gaps, but only a comparison with the original edition can confirm every page.</p>
    </div>
  );
}

export default function BookCheck({ report }) {
  const { label, Icon } = levels[report.level];
  const detail = explanation(report);
  const heading = <>
    <Icon size={22} aria-hidden="true" />
    <span><strong>{label}</strong><span>{detail}</span></span>
  </>;
  return (
    <div className={'bl-check bl-check-' + report.level}>
      {report.files ? (
        <details>
          <summary>
            {heading}
            <ChevronDown size={19} className="bl-check-arrow" aria-hidden="true" />
          </summary>
          <Findings report={report} />
        </details>
      ) : <div className="bl-check-heading">{heading}</div>}
    </div>
  );
}
