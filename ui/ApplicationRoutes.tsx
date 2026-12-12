import { ApplicationDetail } from './ApplicationDetail';
import { ApplicationEditor } from './ApplicationEditor';
import { Applications } from './Applications';
import { SubmissionForm } from './SubmissionForm';
import type { Application } from './Overview';

interface Props {
  selected: string | null;
  items: Application[];
  detail: unknown;
  section: HTMLElement;
  fail: (reason: unknown) => void;
}

export function ApplicationRoutes({ selected, items, detail, section, fail }: Props) {
  if (selected) {
    return <ApplicationDetail data={detail} section={section} fail={fail}
      renderEditor={(item, questions) => <ApplicationEditor item={item} questions={questions} />} />;
  }
  return <Applications items={items} section={section} fail={fail}
    renderSubmission={(draft, instance, cancel) => <SubmissionForm key={instance} draft={draft} cancel={cancel} />} />;
}
