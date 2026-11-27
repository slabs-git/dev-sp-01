const promises = [
  {
    title: "Real",
    body: "Every listing comes from the employer’s own hiring system or a verified employer.",
  },
  {
    title: "Recent",
    body: "Closed roles disappear within a day. Nothing stale, nothing reposted.",
  },
  { title: "Shows its pay", body: "Salary ranges up front, so you never apply blind." },
];

export default function Home() {
  return (
    <main id="main">
      <header className="hero">
        <p className="wordmark">samepath</p>
        <h1>Tech jobs that are real, recent and show their pay.</h1>
        <p className="lede">
          Build your profile once, block by block, and see exactly how well you match each role,
          skill by skill. Free for job seekers, always.
        </p>
      </header>
      <section aria-labelledby="promise-heading" className="promises">
        <h2 id="promise-heading">Our promise</h2>
        <ul>
          {promises.map((p) => (
            <li key={p.title}>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </li>
          ))}
        </ul>
      </section>
      <footer className="footer">
        <p>Launching soon.</p>
      </footer>
    </main>
  );
}
