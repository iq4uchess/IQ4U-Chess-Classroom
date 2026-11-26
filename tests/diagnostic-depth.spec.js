import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  installAuthHook,
  loginAsAdmin
} from "./helpers.js";
import { ENGINE_DEPTH_LIMIT_OPTIONS } from "../src/models/EngineSettings.js";

test.describe("Diagnostic Test - Engine Depth Monitoring", () => {
  test.beforeEach(async ({ page }) => {
    await installAuthHook(page);
    await loginAsAdmin(page);
  });

  test("should monitor Depth Limit slider changes and track depth values", async ({ page }) => {
    // Navigate to admin page
    await page.goto(`${BASE_URL}/#/admin`);
    await page.waitForSelector("text=Admin - Teacher Panel", { timeout: 15000 });

    // Wait for engine to be off initially
    await page.locator("button:has-text('Engine OFF')").first().click();
    
    // Enable engine
    await page.locator("button:has-text('Engine ON')").first().click();
    await page.waitForTimeout(2000);

    // Track the elements we need to monitor
    const depthSlider = page.locator("input[type='range']");
    const depthValueDisplay = page.locator("span:has-text('Depth Limit') ~ span, label:has-text('Depth Limit') + span");
    
    // Inject JavaScript to capture the monitoring information
    const monitoringScript = `
      // Capture window object to store our monitoring data
      window.__ENGINE_MONITORING_DATA = [];
      
      // Intercept relevant state updates
      const originalSetState = Object.prototype.setState;
      const originalReactUpdate = window.setState;
      
      // Override the component state updates to capture depth information
      const captureDepthInfo = () => {
        const now = Date.now();
        
        // Get current slider value
        const sliderValue = Number(window.document.querySelector('input[type=range]').value) || 0;
        
        // Try to get MultiPV depth from the UI
        const renderedDepthElem = document.querySelector('[data-multipv-depth]');
        const renderedDepth = renderedDepthElem ? Number(renderedDepthElem.textContent.replace('depth ', '')) : 0;
        
        // Try to get the multiPvPrimaryRef depth from state (this is tricky to access directly)
        // We'll look for state updates in console logs as well
        
        // Log this info to our monitoring array
        window.__ENGINE_MONITORING_DATA.push({
          time: new Date().toISOString(),
          sliderDepth: sliderValue,
          engineDepth: window.engineDepth || 0,
          refDepth: window.multiPvPrimaryRef?.current?.[1]?.depth || 0,
          stateDepth: window.multiPvPrimaryState?.[0]?.[1]?.depth || 0,
          renderedDepth: renderedDepth
        });
        
        console.log('Monitoring data captured:', {
          time: new Date().toISOString(),
          sliderDepth: sliderValue,
          engineDepth: window.engineDepth || 0,
          refDepth: window.multiPvPrimaryRef?.current?.[1]?.depth || 0,
          stateDepth: window.multiPvPrimaryState?.[0]?.[1]?.depth || 0,
          renderedDepth: renderedDepth
        });
      };

      // Create a timer to periodically check for changes
      window.__monitorInterval = setInterval(captureDepthInfo, 100);
      
      // Also intercept Stockfish worker messages to track depth information
      if (window.Worker) {
        const originalWorkerPostMessage = window.Worker.prototype.postMessage;
        window.Worker.prototype.postMessage = function(message) {
          // Capture worker messages to extract depth information
          if (typeof message === 'string') {
            if (message.includes('depth')) {
              const depthMatch = message.match(/depth (\\d+)/);
              if (depthMatch) {
                const reportedDepth = Number(depthMatch[1]);
                console.log('Worker reported depth:', reportedDepth);
                // Store to our monitoring data
                const lastEntry = window.__ENGINE_MONITORING_DATA[window.__ENGINE_MONITORING_DATA.length - 1];
                if (lastEntry) {
                  lastEntry.depthFromWorker = reportedDepth;
                }
              }
            }
            // Call original method
            return originalWorkerPostMessage.apply(this, arguments);
          }
        };
      }
    `;
    
    // Inject the monitoring script into the page
    await page.evaluate(monitoringScript);
    
    // Set initial slider value to 18
    await depthSlider.fill(String(ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(18)));
    
    // Now change slider to 20
    await depthSlider.fill(String(ENGINE_DEPTH_LIMIT_OPTIONS.indexOf(20)));
    
    // Wait for some time to capture the transition
    await page.waitForTimeout(5000);
    
    // Clear the interval to stop monitoring
    await page.evaluate(() => {
      clearInterval(window.__monitorInterval);
      delete window.__monitorInterval;
    });
    
    // Extract the collected monitoring data
    const monitoringData = await page.evaluate(() => {
      return window.__ENGINE_MONITORING_DATA || [];
    });
    
    console.log("Final Monitoring Data:", JSON.stringify(monitoringData[monitoringData.length - 1], null, 2));
    
    // Check for divergence - values that differ from expected progression
    if (monitoringData.length > 1) {
      const previous = monitoringData[0];
      const current = monitoringData[monitoringData.length - 1];
      
      console.log(`Depth changed from ${previous.sliderDepth} to ${current.sliderDepth}`);
      console.log(`Engine depth: ${current.engineDepth} -> ${current.refDepth} -> ${current.stateDepth} -> ${current.renderedDepth}`);
      
      // Return the data for verification
      return monitoringData;
    }
  });
});