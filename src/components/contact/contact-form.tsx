'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

/**
 * The message form on /contact.
 *
 * This component was written against a real endpoint, had working submit
 * logic, and was mounted by nothing — the contact page rendered its own inline
 * `<form>` with no handler at all, which discarded the message on submit. It
 * is mounted now.
 *
 * Two things were wrong with it besides. The subject `<select>` opened on an
 * option whose value was the empty string, while the API requires at least
 * five characters — so a visitor who filled everything in and did not touch
 * the dropdown got "Subject must be at least 5 characters" and no indication
 * which field meant it. And the labels were not associated with their inputs,
 * so a screen reader announced four unlabelled boxes.
 */

const SUBJECTS = [
  'General enquiry',
  'Catering request',
  'Feedback',
  'Business partnership',
] as const;

export function ContactForm() {
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    subject: SUBJECTS[0] as string,
    message: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      // This used to be a one-second setTimeout followed by an unconditional
      // success toast — the message never left the browser.
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.fullName,
          email: formData.email,
          subject: formData.subject,
          message: formData.message,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const detail = result.details?.[0]?.message as string | undefined;
        throw new Error(
          detail || result.error || 'Could not send your message'
        );
      }

      setFormData({
        fullName: '',
        email: '',
        subject: SUBJECTS[0],
        message: '',
      });

      toast.success('Message sent', {
        description: 'It has reached the restaurant. They will reply by email.',
      });
    } catch (error) {
      toast.error('Message not sent', {
        description:
          error instanceof Error
            ? error.message
            : 'Please try again, or email us directly.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  return (
    <div className="bg-card h-full rounded-xl border p-6 shadow-sm md:p-8">
      <h2 className="text-lg font-semibold tracking-tight">Send a message</h2>
      <p className="text-muted-foreground mt-1 mb-7 text-sm">
        Goes straight to the restaurant.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="contact-name">Your name</Label>
            <Input
              id="contact-name"
              name="name"
              autoComplete="name"
              placeholder="Ada Nwosu"
              value={formData.fullName}
              onChange={e => handleChange('fullName', e.target.value)}
              required
              minLength={2}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="contact-email">Email address</Label>
            <Input
              id="contact-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={formData.email}
              onChange={e => handleChange('email', e.target.value)}
              required
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="contact-subject">What is it about?</Label>
          <select
            id="contact-subject"
            name="subject"
            className="border-input bg-background focus-visible:ring-brand-ring h-10 w-full rounded-md border px-3 text-sm focus-visible:ring-[3px] focus-visible:outline-none"
            value={formData.subject}
            onChange={e => handleChange('subject', e.target.value)}
          >
            {SUBJECTS.map(subject => (
              <option key={subject} value={subject}>
                {subject}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="contact-message">Message</Label>
          <Textarea
            id="contact-message"
            name="message"
            className="resize-none"
            placeholder="How can we help?"
            rows={6}
            value={formData.message}
            onChange={e => handleChange('message', e.target.value)}
            required
            minLength={10}
          />
          <p className="text-muted-foreground text-xs">
            At least 10 characters.
          </p>
        </div>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="md:w-fit"
        >
          {isSubmitting ? 'Sending…' : 'Send message'}
          <Send className="size-4" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
}
