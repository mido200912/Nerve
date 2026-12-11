import { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { ArchitecturalClosing } from './components/ArchitecturalClosing';
import { CommandPalette } from './components/CommandPalette';
import { HeroStage, type ExternalTrigger } from './components/HeroStage';
import { McpSelfHealingSection } from './components/McpSelfHealingSection';
import { Navbar } from './components/Navbar';
import { OpticalXRayLens } from './components/OpticalXRayLens';
import { OscilloscopeSection } from './components/OscilloscopeSection';
import { SetupGeneratorSection } from './components/SetupGeneratorSection';
import { SnapshotInspectorSection } from './components/SnapshotInspectorSection';
import { SqlAndIdeSection } from './components/SqlAndIdeSection';
import { TerminalWorkbenchSection } from './components/TerminalWorkbenchSection';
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
              <XRaySection id="hero" spanId="hero">
                <HeroStage
                  externalTrigger={externalTrigger}
                  onOpenPalette={() => setPaletteOpen(true)}
                />
              </XRaySection>

              <XRaySection id="xray-lens" spanId="route-xray">
                <OpticalXRayLens />
              </XRaySection>

              <XRaySection id="terminal-band" spanId="terminal">
                <TerminalWorkbenchSection />
              </XRaySection>

              <XRaySection id="sql-ide-section" spanId="sql-ide">
                <SqlAndIdeSection />
              </XRaySection>

              <XRaySection id="detectors" spanId="detectors">
                <OscilloscopeSection />
              </XRaySection>

              <XRaySection id="setup" spanId="setup">
                <SetupGeneratorSection />
              </XRaySection>

              <XRaySection id="inspector" spanId="inspector">
                <SnapshotInspectorSection />
              </XRaySection>

              <XRaySection id="mcp-loop" spanId="mcp">
                <McpSelfHealingSection />
              </XRaySection>

              <XRaySection id="specs" spanId="specs">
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
