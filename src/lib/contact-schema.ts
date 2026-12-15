import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null);

/** Fields of a contact, as sent by the form. Links must be http(s) so a saved value can never be a script URL. */
export const ContactBody = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  title: optionalText(120),
  email: optionalText(200).refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That doesn't look like an email address"),
  phone: optionalText(60),
  linkedinUrl: optionalText(300).refine((v) => v === null || /^https?:\/\//i.test(v), "LinkedIn link must start with https://"),
  notes: z.string().max(5000).default(""),
});
