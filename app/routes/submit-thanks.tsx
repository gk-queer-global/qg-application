import type { Route } from './+types/submit-thanks';

export const meta: Route.MetaFunction = () => [{ title: 'Thank you | QueerGlobal Resources' }];

export default function SubmitThanks() {
  return (
    <section aria-labelledby="thanks-title">
      <h1 id="thanks-title">Thank you</h1>
      <p className="notice" role="status">
        Your resource was received and is waiting for review. It will appear in the directory once a volunteer approves it.
      </p>
      <p>
        <a href="/submit">Submit another resource</a> or <a href="/">go back to the directory</a>.
      </p>
    </section>
  );
}
