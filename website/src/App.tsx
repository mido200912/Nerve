import { MotionConfig } from 'framer-motion';
import { ClosingCtaFooter } from './components/ClosingCtaFooter';
import { DetectorsSwitchboard } from './components/DetectorsSwitchboard';
import { HeroDiagnosticBench } from './components/HeroDiagnosticBench';
import { McpHubSection } from './components/McpHubSection';
import { Navbar } from './components/Navbar';
import { SignalSpine } from './components/SignalSpine';
import { SpecSheetSection } from './components/SpecSheetSection';
import { XRayHud } from './components/XRayHud';
import { XRaySection } from './components/XRaySection';
import { ZeroCodeSection } from './components/ZeroCodeSection';
import { XRayProvider } from './context/XRayContext';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <XRayProvider>
        <div className="relative min-h-screen bg-[#08080A] text-[#F4F4F0]">
          {/* Subtle 2% SVG fractal noise + faint 1px architectural grid */}
          <div aria-hidden="true" className="noise-overlay" />
          <div
            aria-hidden="true"
            className="blueprint-grid pointer-events-none fixed inset-0 opacity-35"
          />

          <Navbar />
          <SignalSpine />
          <XRayHud />

          <main className="relative z-10">
            <XRaySection id="hero" spanId="SPAN_00 :: HERO_BENCH" timestampTag="000ms">
              <HeroDiagnosticBench />
            </XRaySection>

            <XRaySection
              id="zero-code"
              spanId="SPAN_01 :: ZERO_CODE_INJECT"
              timestampTag="014ms"
            >
              <ZeroCodeSection />
            </XRaySection>

            <XRaySection
              id="detectors"
              spanId="SPAN_02 :: ANOMALY_SWITCHBOARD"
              timestampTag="428ms"
            >
              <DetectorsSwitchboard />
            </XRaySection>

            <XRaySection id="mcp" spanId="SPAN_03 :: MCP_HUB" timestampTag="MCP">
              <McpHubSection />
            </XRaySection>

            <XRaySection id="specs" spanId="SPAN_04 :: ARCH_SPECS" timestampTag="024ms">
              <SpecSheetSection />
            </XRaySection>

            <XRaySection id="ship" spanId="SPAN_05 :: QUICKSTART_SHIP" timestampTag="SHIP">
              <ClosingCtaFooter />
            </XRaySection>
          </main>
        </div>
      </XRayProvider>
    </MotionConfig>
  );
}

export default App;
