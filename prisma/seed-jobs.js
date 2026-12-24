import { db } from "../src/config/database.js";

// Starter job posts for the storefront careers page. Running this repeatedly is
// safe: a post with the same title is left as it is, so edits made in the admin
// site are never overwritten.
const jobs = [
  {
    title: "Operations Executive",
    department: "Operations",
    city: "Lahore",
    employmentType: "Full time",
    description:
      "Keep daily orders moving. You check the order queue, solve delays with vendors and riders, and report the numbers to the operations lead.",
    requirements: [
      "1 to 3 years in e-commerce, delivery or retail operations",
      "Clear English and Urdu, written and spoken",
      "Comfortable with spreadsheets and order dashboards",
      "Able to work one weekend shift per month",
    ].join("\n"),
  },
  {
    title: "Software Engineer (Full Stack)",
    department: "Technology",
    city: "Lahore",
    employmentType: "Full time",
    description:
      "Build and ship features for the Barwaqt storefront, vendor portal and delivery tools. You own your work from the first ticket to the live release.",
    requirements: [
      "2 or more years building web apps in TypeScript",
      "React or Next.js on the front end, Node.js and SQL on the back end",
      "You write tests for the code you ship",
      "You explain your work in simple words",
    ].join("\n"),
  },
  {
    title: "Customer Support Specialist",
    department: "Support",
    city: "Karachi",
    employmentType: "Full time",
    description:
      "Answer customer messages about orders, payments and returns by email, phone and WhatsApp. You close most cases on the first reply.",
    requirements: [
      "1 year in customer service, online support preferred",
      "Strong written Urdu and English",
      "Patience with angry customers and clear notes for the team",
      "Ready for a 9:00 to 18:00 shift, Monday to Saturday",
    ].join("\n"),
  },
];

async function main() {
  let created = 0;
  for (const job of jobs) {
    const existing = await db.jobPost.findFirst({
      where: { title: job.title },
      select: { id: true },
    });
    if (existing) continue;
    await db.jobPost.create({ data: { ...job, active: true } });
    created += 1;
  }
  const total = await db.jobPost.count();
  console.log(
    `Seeded ${created} new job post(s). ${total} job post(s) in the database.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
