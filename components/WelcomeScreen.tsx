'use client';

import { ArrowRight, AudioLines, ChevronDown, Hash, Headphones, MessageCircle, Radio, ShieldCheck, Sparkles, UsersRound, Video, Volume2 } from 'lucide-react';
import styles from './WelcomeScreen.module.css';

type Props = { onSignIn: () => void; onRegister: () => void };

function BrandMark({ size = 34 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <defs><linearGradient id="cord-mark" x1="4" y1="2" x2="36" y2="39" gradientUnits="userSpaceOnUse"><stop stopColor="#a99cff"/><stop offset=".48" stopColor="#7669f5"/><stop offset="1" stopColor="#4c78f7"/></linearGradient></defs>
    <rect width="40" height="40" rx="13" fill="url(#cord-mark)"/>
    <path d="M9 11a5 5 0 0 1 5-5h13a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5h-7l-6 5v-5a5 5 0 0 1-5-5V11Z" fill="white"/>
    <path d="M6 16v9a6 6 0 0 0 6 6h2v4l6-4h7a6 6 0 0 0 6-6" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M15 15h11M15 19h7" stroke="#635BFF" strokeWidth="2.3" strokeLinecap="round"/>
  </svg>;
}

function Waveform() {
  const heights = [9, 17, 12, 25, 34, 18, 29, 38, 21, 12, 25, 17, 31, 13, 22, 10];
  return <span className={styles.wave} aria-hidden="true">{heights.map((h, i) => <i key={i} style={{ height: h }} />)}</span>;
}

function ProductPreview() {
  return <div className={styles.previewScene} aria-label="Illustration of the Cordspace chat workspace">
    <div className={styles.orbitOne} aria-hidden="true"/><div className={styles.orbitTwo} aria-hidden="true"/>
    <div className={styles.previewWindow} aria-hidden="true">
      <div className={styles.windowBar}><span className={styles.windowDots}><i/><i/><i/></span><span>Workspace preview</span><span className={styles.windowLock}><ShieldCheck size={13}/></span></div>
      <div className={styles.windowBody}>
        <div className={styles.mockRail}><span className={styles.mockBrand}><BrandMark size={29}/></span><span className={styles.railTile}>S</span><span className={styles.railTile}>N</span><span className={styles.railTile}>O</span></div>
        <div className={styles.mockSidebar}>
          <strong>Studio North <ChevronDown size={13}/></strong>
          <small>TEXT CHANNELS</small>
          <div className={styles.mockSelected}><Hash size={16}/> general</div>
          <div><Hash size={16}/> design</div>
          <div><Hash size={16}/> releases</div>
          <small>VOICE CHANNELS</small>
          <div><Volume2 size={16}/> Lounge</div>
          <div className={styles.mockOnline}><i/> 3 connected</div>
        </div>
        <div className={styles.mockChat}>
          <div className={styles.mockHeading}><Hash size={17}/> <b>general</b><span><MessageCircle size={15}/></span></div>
          <div className={styles.mockMessages}>
            <div className={styles.mockMessage}><span className={styles.avatarA}>A</span><div><b>Alex Rivera</b><small>10:24 AM</small><p>Welcome to the studio! 👋</p></div></div>
            <div className={styles.mockMessage}><span className={styles.avatarB}>M</span><div><b>Maya Chen</b><small>10:26 AM</small><p>Just shared the new concepts.</p><span className={styles.reaction}>✨ 4</span></div></div>
            <div className={styles.mockMessage}><span className={styles.avatarC}>J</span><div><b>Jordan Lee</b><small>10:28 AM</small><p>Let’s hop on a call.</p></div></div>
          </div>
          <div className={styles.mockInput}>＋ <span>Message #general</span> <Sparkles size={14}/></div>
        </div>
      </div>
    </div>
    <div className={styles.voiceCard} aria-hidden="true"><span className={styles.voiceIcon}><AudioLines size={19}/></span><div><strong>Voice lounge</strong><small><i/> Live conversation</small></div><Waveform/></div>
    <div className={styles.floatingBadge} aria-hidden="true"><Video size={17}/></div>
  </div>;
}

const features = [
  { icon: MessageCircle, title: 'Real-time messaging', text: 'Keep conversations flowing across channels and direct messages.' },
  { icon: Headphones, title: 'Voice & video', text: 'Jump into calls and share your screen with your community.' },
  { icon: UsersRound, title: 'Spaces for everyone', text: 'Organize members, roles and channels in your own servers.' },
];

export default function WelcomeScreen({ onSignIn, onRegister }: Props) {
  return <div className={styles.page}>
    <div className={styles.ambient} aria-hidden="true"/>
    <header className={styles.header}>
      <a className={styles.brand} href="#welcome-top" aria-label="Cordspace home"><BrandMark/><span>Cordspace</span></a>
      <nav className={styles.nav} aria-label="Welcome navigation">
        <a href="#features">Features</a>
        <button className={styles.signIn} onClick={onSignIn}>Sign in</button>
        <button className={styles.navCta} onClick={onRegister}>Get started <ArrowRight size={16}/></button>
      </nav>
    </header>
    <main id="welcome-top" className={styles.main}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.eyebrow}><span><Radio size={14}/></span> YOUR COMMUNITY WORKSPACE</div>
          <h1>Where your<br/>community <em>connects.</em></h1>
          <p>Bring your people together in one space for real-time conversations, voice calls and communities that feel like home.</p>
          <div className={styles.actions}>
            <button className={styles.primary} onClick={onRegister}>Create an account <ArrowRight size={19}/></button>
            <button className={styles.secondary} onClick={onSignIn}>Sign in</button>
          </div>
          <div className={styles.heroNote}><ShieldCheck size={16}/> Your space, your community</div>
        </div>
        <ProductPreview/>
      </section>
      <section id="features" className={styles.features}>
        <div className={styles.sectionHeading}><span>EXPLORE CORDSPACE</span><h2>Everything your community needs</h2></div>
        <div className={styles.featureGrid}>
          {features.map(({ icon: Icon, title, text }) => <article className={styles.feature} key={title}>
            <span className={styles.featureIcon}><Icon size={21}/></span><h3>{title}</h3><p>{text}</p>
          </article>)}
        </div>
      </section>
    </main>
    <footer className={styles.footer}><span>Cordspace</span><span>Built for conversations.</span></footer>
  </div>;
}
