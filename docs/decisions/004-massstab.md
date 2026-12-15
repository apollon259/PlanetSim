# ADR 004 · Planetarer Maßstab und lokale Detailstufen

**Status** · Native Anwendung

Ein Planet mit mehreren Millionen Metern Radius soll auch Kamerabewegungen knapp über dem Gelände darstellen. Bei absoluten Weltkoordinaten gehen in einfacher Gleitkommagenauigkeit kleine Abstände verloren.

Der [Renderer](../../native/src/renderer.cpp) übergibt kamerabezogene Offsets und lokale Phasen. [lod.hpp](../../native/src/lod.hpp) verfeinert die sichtbaren Bereiche der sechs Kugelflächen. [planet.hlsl](../../native/shaders/planet.hlsl) verarbeitet die Geometrie auf der GPU.

Die sichtbare Detailgröße sagt nichts über die Zellgröße der globalen Geologierechnung aus. Die [Modellgrenzen](../../native/README.md#modellgrenzen-und-skalierung) dokumentieren beide Auflösungen. Die [Kernprüfung](../../native/src/tests.cpp) kontrolliert unter anderem die Übergänge zwischen Detailstufen.
