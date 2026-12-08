import { MotionConfig } from 'framer-motion';
import { ArchitecturalClosing } from './components/ArchitecturalClosing';
import { HeroStage } from './components/HeroStage';
import { McpSelfHealingSection } from './components/McpSelfHealingSection';
import { Navbar } from './components/Navbar';
import { OpticalXRayLens } from './components/OpticalXRayLens';
import { OscilloscopeSection } from './components/OscilloscopeSection';
import { XRayHud } from './components/XRayHud';
import { XRaySection } from './components/XRaySection';
import { XRayProvider } from './context/XRayContext';

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <XRayProvider>
        <div className="relative min-h-screen bg-[#050507] text-[#F4F4F0]">
          {/* Subtle 1.8% fine optical film grain */}
          <div aria-hidden="true" className="noise-overlay" />

          <Navbar />
          <XRayHud />

          <main className="relative z-10">
            <XRaySection id="hero" spanId="SPAN_01 :: OPTICAL_STAGE">
              <HeroStage />
            </XRaySection>

            <XRaySection id="xray-lens" spanId="SPAN_02 :: OPTICAL_LENS">
              <OpticalXRayLens />
            </XRaySection>

            <XRaySection id="detectors" spanId="SPAN_03 :: OSCILLOSCOPE">
              <OscilloscopeSection />
            </XRaySection>

            <XRaySection id="mcp-loop" spanId="SPAN_04 :: MCP_HEALING_HUB">
              <McpSelfHealingSection />
            </XRaySection>

            <XRaySection id="specs" spanId="SPAN_05 :: SPEC_AND_SHIP">
              <ArchitecturalClosing />
            </XRaySection>
          </main>
        </div>
      </XRayProvider>
    </MotionConfig>
  );
}

export default App;
