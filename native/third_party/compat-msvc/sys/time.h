// Ersatz für das POSIX-Header <sys/time.h>, den Magrathea nur zur Laufzeitmessung
// über gettimeofday nutzt. Wird ausschließlich beim MSVC-Build von Magrathea eingebunden.
#pragma once
#include <chrono>
#include <winsock2.h> // struct timeval
inline int gettimeofday(struct timeval *tv, void *) {
    auto us = std::chrono::duration_cast<std::chrono::microseconds>(
                  std::chrono::system_clock::now().time_since_epoch())
                  .count();
    tv->tv_sec = long(us / 1000000);
    tv->tv_usec = long(us % 1000000);
    return 0;
}
