import { useEffect, useRef } from 'react';
import { data, Form, redirect, useNavigation } from 'react-router';
import { ValidationError } from '@queerglobal/hub-edge';
import { FormFieldControl } from '../components/form-field';
import { ResourceForm } from '../domain/resource-form';
import { applicationOf } from '../server/application-context.server';
import type { Route } from './+types/submit';

export const meta: Route.MetaFunction = () => [{ title: 'Submit a resource | QueerGlobal Resources' }];

/**
 * Validates the submission on the server with the contract's JSON Schema
 * (the same check the API runs) and stores it as pending. Works without
 * JavaScript: a plain form post, then a redirect (post/redirect/get).
 */
export async function action({ request, context }: Route.ActionArgs) {
  const application = applicationOf(context);
  const form = await application.errors.guard(request, async () => {
    application.origin.assert(request);
    return request.formData();
  });
  try {
    await application.directory.submit(ResourceForm.toSubmission(form));
  } catch (error) {
    if (error instanceof ValidationError) {
      return data({ values: ResourceForm.valuesOf(form), errors: ResourceForm.errorsOf(error.issues) }, { status: 400 });
    }
    throw application.errors.toResponse(error, request);
  }
  return redirect('/submit/thanks');
}

export default function Submit({ actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const summary = useRef<HTMLDivElement>(null);
  const errors: Readonly<Record<string, string>> = actionData?.errors ?? {};
  const values: Readonly<Record<string, string>> = actionData?.values ?? {};
  const errorEntries = Object.entries(errors);

  useEffect(() => {
    if (errorEntries.length > 0) summary.current?.focus();
  }, [actionData]);

  return (
    <>
      <h1>Submit a resource</h1>
      <p>Tell us about a service, group or event. A volunteer checks every submission before it is listed.</p>
      {errorEntries.length > 0 ? (
        <div className="error-summary" role="alert" aria-labelledby="error-summary-title" tabIndex={-1} ref={summary}>
          <h2 id="error-summary-title">There is a problem</h2>
          <ul>
            {errorEntries.map(([name, message]) => (
              <li key={name}>
                {ResourceForm.field(name) ? <a href={`#field-${name}`}>{message}</a> : message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Form method="post" noValidate aria-label="Submit a resource">
        {ResourceForm.fields().map((field) => (
          <FormFieldControl key={field.name} field={field} value={values[field.name] ?? ''} error={errors[field.name]} />
        ))}
        <button type="submit" disabled={navigation.state === 'submitting'}>
          {navigation.state === 'submitting' ? 'Sending…' : 'Send for review'}
        </button>
      </Form>
    </>
  );
}
