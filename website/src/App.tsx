import { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { ArchitecturalClosing } from './components/ArchitecturalClosing';
import { CommandPalette } from './components/CommandPalette';
import { HeroStage, type ExternalTrigger } from './components/HeroStage';
import { McpSelfHealingSection } from './components/McpSelfHealingSection';
import { Navbar } from './components/Navbar';
import { OpticalXRayLens } from './components/OpticalXRayLens';
import { OscilloscopeSection } from './components/OscilloscopeSection';
import { XRayHud } from './components/XRayHud';
import { XRaySection } from './components/XRaySection';
import { ThemeProvider } from './context/ThemeContext';
import { XRayProvider } from './context/XRayContext';
import type { ScenarioId } from './data/heroScenarios';

export function App() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [externalTrigger, setExternalTrigger] = useState<ExternalTrigger | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleFireScenario = (scenarioId: ScenarioId) => {
    setExternalTrigger({ scenarioId, nonce: Date.now() });
  };

  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <XRayProvider>
          <div className="relative min-h-screen bg-void text-ink">
            <div aria-hidden="true" className="noise-overlay" />

            <Navbar onOpenPalette={() => setPaletteOpen(true)} />
            <XRayHud />
            <CommandPalette
              open={paletteOpen}
              onClose={() => setPaletteOpen(false)}
              onFireScenario={handleFireScenario}
            />

            <main className="relative z-10">
              <XRaySection id="hero" spanId="SPAN_01 :: LIVE_PULSE_STAGE">
                <HeroStage
                  externalTrigger={externalTrigger}
                  onOpenPalette={() => setPaletteOpen(true)}
                />
              </XRaySection>

              <XRaySection id="xray-lens" spanId="SPAN_02 :: AUTOPSY_LENS">
                <OpticalXRayLens />
              </XRaySection>

              <XRaySection id="detectors" spanId="SPAN_03 :: OSCILLOSCOPE">
                <OscilloscopeSection />
              </XRaySection>

              <XRaySection id="mcp-loop" spanId="SPAN_04 :: MCP_CONTROL_ROOM">
                <McpSelfHealingSection />
              </XRaySection>

              <XRaySection id="specs" spanId="SPAN_05 :: SPEC_AND_SHIP">
                <ArchitecturalClosing onOpenPalette={() => setPaletteOpen(true)} />
              </XRaySection>
            </main>
          </div>
        </XRayProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

export default App;
