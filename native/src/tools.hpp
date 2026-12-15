#pragma once
// Aufruf der unverändert gebauten Fachprogramme Magrathea und VPLanet.
// Beide laufen als eigene Prozesse aus dem Ordner tools. Eingaben werden als
// Textdateien übergeben, Ergebnisse als Textdateien gelesen. Gleiche Eingaben
// liefern gleiche Ergebnisse; sie werden im Ordner Zwischenspeicher abgelegt.
#include <filesystem>
#include <map>
#include <string>

namespace tools {
// Liefert den Text der Ergebnisdatei `result` nach einem Lauf von `exe` mit den
// Eingabedateien `inputs` (Dateiname -> Inhalt). Das Programm startet in
// `workdir` relativ zum Projektordner, bei leerem `workdir` im temporären
// Arbeitsordner mit den Eingaben; Platzhalter {DIR} in Eingaben und Argumenten wird durch den
// temporären Arbeitsordner ersetzt. Wirft bei fehlendem Programm.
std::string run(const std::string &exe, const std::wstring &workdir,
                const std::map<std::string, std::string> &inputs, const std::string &args,
                const std::string &result);
// Ordner der Hilfsprogramme und der Fachdaten relativ zum Projektordner.
std::filesystem::path root();
} // namespace tools
